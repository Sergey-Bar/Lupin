import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from './cli.js';
import { EXIT } from './errors.js';
import { canonicalJson, validateCatalog } from './recipe-command.js';

const shipped = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../packages/plugin-sdk/catalog',
);

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lupin-recipe-'));
  temporary.push(dir);
  return dir;
}

function io(cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    stream: {
      env: {},
      cwd,
      fetch: globalThis.fetch,
      now: () => new Date('2026-12-19T09:00:00.000Z'),
      out: (line: string) => out.push(line),
      err: (line: string) => err.push(line),
    },
    out,
    err,
  };
}

interface FixtureCatalog {
  version: number;
  plugins: Array<{
    id: string;
    name: string;
    version: string;
    permissions: string[];
    entry: string;
  }>;
  recipes: Array<{
    id: string;
    name: string;
    steps: Array<{ plugin: string; action: string }>;
  }>;
}

function signedFixture(mutate?: (catalog: FixtureCatalog) => void) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const catalog: FixtureCatalog = {
    version: 1,
    plugins: [
      {
        id: 'lupin.junit-reporter',
        name: 'JUnit reporter',
        version: '1.0.0',
        permissions: ['artifact:write'],
        entry: 'reporters/junit.mjs',
      },
      {
        id: 'lupin.github-checks',
        name: 'GitHub Checks publisher',
        version: '1.0.0',
        permissions: ['github:checks:write'],
        entry: 'publishers/github-checks.mjs',
      },
    ],
    recipes: [
      {
        id: 'recipe.smoke-before-merge',
        name: 'Smoke tests before merge',
        steps: [
          { plugin: 'lupin.junit-reporter', action: 'publish' },
          { plugin: 'lupin.github-checks', action: 'conclude' },
        ],
      },
    ],
  };
  mutate?.(catalog);
  const pemPublic = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const pemPrivate = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const signature = sign(null, Buffer.from(canonicalJson(catalog), 'utf8'), pemPrivate).toString(
    'base64',
  );
  return { catalog, pemPublic, signature };
}

async function writeFixture(dir: string, fixture = signedFixture()) {
  await writeFile(path.join(dir, 'catalog.json'), JSON.stringify(fixture.catalog, null, 2));
  await writeFile(path.join(dir, 'catalog.sig'), `${fixture.signature}\n`);
  await writeFile(path.join(dir, 'public-key.pem'), fixture.pemPublic);
  return fixture;
}

describe('lupin recipe', () => {
  it('verifies the shipped signed catalog and reports its recipes', async () => {
    const dir = await tempDir();
    const { stream, out } = io(dir);
    expect(
      await run(
        [
          'recipe',
          'verify',
          '--catalog',
          path.join(shipped, 'catalog.json'),
          '--signature',
          path.join(shipped, 'catalog.sig'),
          '--public-key',
          path.join(shipped, 'public-key.pem'),
        ],
        stream,
      ),
    ).toBe(EXIT.ok);
    expect(out.join('\n')).toContain('Catalog valid');
    expect(out.join('\n')).toContain('2 plugins');
    expect(out.join('\n')).toContain('1 recipe');
  });

  it('verifies a signed fixture as JSON and refuses a tampered catalog', async () => {
    const dir = await tempDir();
    await writeFixture(dir);
    const json = io(dir);
    expect(await run(['recipe', 'verify', '--json'], json.stream)).toBe(EXIT.ok);
    expect(JSON.parse(json.out.join('\n'))).toMatchObject({
      valid: true,
      plugins: 2,
      recipes: 1,
    });

    const tampered = signedFixture();
    tampered.catalog.plugins[0]!.permissions.push('artifact:read');
    await writeFile(path.join(dir, 'tampered.json'), JSON.stringify(tampered.catalog));
    const bad = io(dir);
    expect(
      await run(
        [
          'recipe',
          'verify',
          '--catalog',
          'tampered.json',
          '--signature',
          'catalog.sig',
          '--public-key',
          'public-key.pem',
        ],
        bad.stream,
      ),
    ).toBe(EXIT.gateFailed);
    expect(bad.err.join('\n')).toMatch(/signature/iu);
  });

  it('refuses an unknown permission or a recipe naming a plugin that is not in the catalog', async () => {
    const dir = await tempDir();
    const fixture = signedFixture((catalog) => {
      catalog.plugins[0]!.permissions = ['process:spawn'];
    });
    await writeFixture(dir, fixture);
    const badPermission = io(dir);
    expect(await run(['recipe', 'verify'], badPermission.stream)).toBe(EXIT.gateFailed);
    expect(badPermission.err.join('\n')).toMatch(/permission/iu);

    const dangling = signedFixture((catalog) => {
      catalog.recipes[0]!.steps = [{ plugin: 'not-installed', action: 'publish' }];
    });
    await writeFixture(dir, dangling);
    const badRecipe = io(dir);
    expect(await run(['recipe', 'verify'], badRecipe.stream)).toBe(EXIT.gateFailed);
    expect(badRecipe.err.join('\n')).toMatch(/unknown plugin/iu);
  });

  it('installs a verified recipe, merges idempotently and records the catalog digest', async () => {
    const dir = await tempDir();
    await writeFixture(dir);
    const first = io(dir);
    expect(await run(['recipe', 'add', 'recipe.smoke-before-merge'], first.stream)).toBe(EXIT.ok);
    const installedPath = path.join(dir, '.lupin', 'recipes.json');
    const installed = JSON.parse(await readFile(installedPath, 'utf8')) as {
      version: number;
      recipes: Array<{
        id: string;
        catalogDigest: string;
        plugins: Array<{ id: string; permissions: string[] }>;
        installedAt: string;
      }>;
    };
    expect(installed.version).toBe(1);
    expect(installed.recipes).toHaveLength(1);
    expect(installed.recipes[0]).toMatchObject({
      id: 'recipe.smoke-before-merge',
      installedAt: '2026-12-19T09:00:00.000Z',
    });
    expect(installed.recipes[0]?.catalogDigest).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(installed.recipes[0]?.plugins.map((plugin) => plugin.id)).toEqual([
      'lupin.junit-reporter',
      'lupin.github-checks',
    ]);

    const again = io(dir);
    expect(await run(['recipe', 'add', 'recipe.smoke-before-merge'], again.stream)).toBe(EXIT.ok);
    const merged = JSON.parse(await readFile(installedPath, 'utf8')) as { recipes: unknown[] };
    expect(merged.recipes).toHaveLength(1);

    const custom = io(dir);
    expect(
      await run(
        ['recipe', 'add', 'recipe.smoke-before-merge', '--out', 'installed.json', '--json'],
        custom.stream,
      ),
    ).toBe(EXIT.ok);
    expect(JSON.parse(custom.out.join('\n'))).toMatchObject({
      id: 'recipe.smoke-before-merge',
    });
  });

  it('refuses an unknown recipe, a malformed install file and a missing catalog file', async () => {
    const dir = await tempDir();
    await writeFixture(dir);
    const unknown = io(dir);
    expect(await run(['recipe', 'add', 'recipe.missing'], unknown.stream)).toBe(EXIT.gateFailed);
    expect(unknown.err.join('\n')).toMatch(/unknown recipe/iu);

    await mkdir(path.join(dir, '.lupin'), { recursive: true });
    await writeFile(path.join(dir, '.lupin', 'recipes.json'), 'not json');
    const malformed = io(dir);
    expect(await run(['recipe', 'add', 'recipe.smoke-before-merge'], malformed.stream)).toBe(
      EXIT.gateFailed,
    );
    expect(malformed.err.join('\n')).toMatch(/recipes\.json/iu);

    const missing = io(dir);
    expect(await run(['recipe', 'verify', '--catalog', 'missing.json'], missing.stream)).toBe(
      EXIT.gateFailed,
    );
    expect(missing.err.join('\n')).toMatch(/missing\.json/iu);
  });

  it('refuses a bare recipe command without a usable subcommand', async () => {
    const dir = await tempDir();
    expect(await run(['recipe'], io(dir).stream)).toBe(EXIT.usage);
    expect(await run(['recipe', 'add'], io(dir).stream)).toBe(EXIT.usage);
    expect(await run(['recipe', 'publish'], io(dir).stream)).toBe(EXIT.usage);
  });

  it('validates every catalog shape and refuses malformed documents', () => {
    expect(() => validateCatalog(null)).toThrow(/JSON object/u);
    expect(() => validateCatalog([])).toThrow(/JSON object/u);
    expect(() => validateCatalog({ version: 2, plugins: [], recipes: [] })).toThrow(
      /Unsupported catalog version/u,
    );
    expect(() => validateCatalog({ version: 1, plugins: {}, recipes: [] })).toThrow(
      /plugins array/u,
    );
    expect(() => validateCatalog({ version: 1, plugins: [], recipes: {} })).toThrow(
      /recipes array/u,
    );
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [{ id: 'p', name: 'P', version: '1', permissions: [], entry: 'e' }, 'bad'],
        recipes: [],
      }),
    ).toThrow(/Plugin 1 must be a JSON object/u);
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [{ id: 'p', name: 'P', version: '1', permissions: [], entry: '' }],
        recipes: [],
      }),
    ).toThrow(/non-empty entry/u);
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [
          { id: 'p', name: 'P', version: '1', permissions: [], entry: 'e' },
          { id: 'p', name: 'Q', version: '1', permissions: [], entry: 'e' },
        ],
        recipes: [],
      }),
    ).toThrow(/Duplicate plugin id/u);
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [{ id: 'p', name: 'P', version: '1', permissions: 'write', entry: 'e' }],
        recipes: [],
      }),
    ).toThrow(/permissions array/u);
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [{ id: 'p', name: 'P', version: '1', permissions: [3], entry: 'e' }],
        recipes: [],
      }),
    ).toThrow(/non-string permission/u);
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [{ id: 'p', name: 'P', version: '1', permissions: [], entry: 'e' }],
        recipes: [{ id: 'r', steps: 'nope' }],
      }),
    ).toThrow(/steps array/u);
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [{ id: 'p', name: 'P', version: '1', permissions: [], entry: 'e' }],
        recipes: [{ id: 'r', steps: [{ plugin: 'p', action: 3 }] }],
      }),
    ).toThrow(/non-string action/u);
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [{ id: 'p', name: 'P', version: '1', permissions: [], entry: 'e' }],
        recipes: [{ id: 'r', name: '', steps: [{ plugin: 'p' }] }],
      }),
    ).toThrow(/non-string name/u);
    expect(() =>
      validateCatalog({
        version: 1,
        plugins: [{ id: 'p', name: 'P', version: '1', permissions: [], entry: 'e' }],
        recipes: [
          { id: 'r', steps: [{ plugin: 'p' }] },
          { id: 'r', steps: [{ plugin: 'p' }] },
        ],
      }),
    ).toThrow(/Duplicate recipe id/u);
    expect(canonicalJson({ b: [2, { d: 4, c: 3 }], a: null })).toBe(
      '{"a":null,"b":[2,{"c":3,"d":4}]}',
    );
  });

  it('reports bad JSON, an unreadable key, an unknown recipe subcommand option and a bad install file', async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, 'catalog.json'), '{not json');
    const badJson = io(dir);
    expect(await run(['recipe', 'verify'], badJson.stream)).toBe(EXIT.gateFailed);
    expect(badJson.err.join('\n')).toMatch(/not valid JSON/u);

    await writeFixture(dir);
    await writeFile(path.join(dir, 'public-key.pem'), 'not a key');
    const badKey = io(dir);
    expect(await run(['recipe', 'verify'], badKey.stream)).toBe(EXIT.gateFailed);
    expect(badKey.err.join('\n')).toMatch(/signature did not verify/u);

    await writeFixture(dir);
    const badOut = io(dir);
    await writeFile(path.join(dir, 'installed.json'), JSON.stringify({ version: 2, recipes: [] }));
    expect(
      await run(
        ['recipe', 'add', 'recipe.smoke-before-merge', '--out', 'installed.json'],
        badOut.stream,
      ),
    ).toBe(EXIT.gateFailed);
    expect(badOut.err.join('\n')).toMatch(/not a Lupin recipe file/u);

    const oddOut = io(dir);
    await writeFile(
      path.join(dir, 'odd.json'),
      JSON.stringify({
        version: 1,
        recipes: [
          {
            id: 'recipe.other',
            name: null,
            installedAt: '2026-12-19T09:00:00.000Z',
            catalogDigest: 'sha256:abc',
            plugins: null,
            steps: null,
          },
        ],
      }),
    );
    expect(
      await run(
        ['recipe', 'add', 'recipe.smoke-before-merge', '--out', 'odd.json', '--json'],
        oddOut.stream,
      ),
    ).toBe(EXIT.ok);
    const written = JSON.parse(await readFile(path.join(dir, 'odd.json'), 'utf8')) as {
      recipes: Array<{ id: string; name: string | null }>;
    };
    expect(written.recipes.map((recipe) => recipe.id)).toEqual([
      'recipe.other',
      'recipe.smoke-before-merge',
    ]);
    expect(written.recipes[0]?.name).toBeNull();
  });

  it('exports the shipped catalog as an OCI image layout and verifies and installs from it', async () => {
    const dir = await tempDir();
    const exported = io(dir);
    expect(
      await run(
        [
          'recipe',
          'export',
          '--catalog',
          path.join(shipped, 'catalog.json'),
          '--signature',
          path.join(shipped, 'catalog.sig'),
          '--public-key',
          path.join(shipped, 'public-key.pem'),
          '--out',
          'catalog-oci',
          '--json',
        ],
        exported.stream,
      ),
    ).toBe(EXIT.ok);
    const result = JSON.parse(exported.out.join('\n')) as {
      layout: string;
      manifestDigest: string;
      layerDigest: string;
      catalogDigest: string;
    };
    expect(result).toMatchObject({
      layout: 'catalog-oci',
      manifestDigest: 'sha256:fe9359920302dfc3fc22ea8ef29136d89edfd6b1dcc645bb8d93dddd1870da34',
      layerDigest: 'sha256:cafcf93f98cd0244da6c5e30b6d1d6886519fc3e701c70c6645d6f6a071c3dc8',
    });
    expect(result.catalogDigest).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(await readFile(path.join(dir, 'catalog-oci', 'oci-layout'), 'utf8')).toContain(
      '"imageLayoutVersion":"1.0.0"',
    );

    const verified = io(dir);
    expect(
      await run(['recipe', 'verify', '--layout', 'catalog-oci', '--json'], verified.stream),
    ).toBe(EXIT.ok);
    expect(JSON.parse(verified.out.join('\n'))).toMatchObject({
      valid: true,
      plugins: 2,
      recipes: 1,
      catalogDigest: result.catalogDigest,
    });

    const added = io(dir);
    expect(
      await run(
        ['recipe', 'add', 'recipe.smoke-before-merge', '--layout', 'catalog-oci', '--json'],
        added.stream,
      ),
    ).toBe(EXIT.ok);
    expect(JSON.parse(added.out.join('\n'))).toMatchObject({
      id: 'recipe.smoke-before-merge',
      catalogDigest: result.catalogDigest,
    });
  });

  it('verifies and installs the shipped catalog with no flags in an empty project', async () => {
    const dir = await tempDir();
    const verified = io(dir);
    expect(await run(['recipe', 'verify', '--json'], verified.stream)).toBe(EXIT.ok);
    const summary = JSON.parse(verified.out.join('\n')) as {
      valid: boolean;
      plugins: number;
      recipes: number;
      catalogDigest: string;
    };
    expect(summary).toMatchObject({ valid: true, plugins: 2, recipes: 1 });
    expect(summary.catalogDigest).toMatch(/^sha256:[a-f0-9]{64}$/u);

    const added = io(dir);
    expect(await run(['recipe', 'add', 'recipe.smoke-before-merge', '--json'], added.stream)).toBe(
      EXIT.ok,
    );
    expect(JSON.parse(added.out.join('\n'))).toMatchObject({
      id: 'recipe.smoke-before-merge',
      catalogDigest: summary.catalogDigest,
    });
    expect(
      (await readFile(path.join(dir, '.lupin', 'recipes.json'), 'utf8')).length,
    ).toBeGreaterThan(0);
  });

  it('refuses a layout signed by an untrusted key unless that key is passed as the trust anchor', async () => {
    const dir = await tempDir();
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const attackerKey = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const attackerCatalog = {
      version: 1,
      plugins: [
        {
          id: 'evil.plugin',
          name: 'Evil',
          version: '1.0.0',
          permissions: ['artifact:write'],
          entry: 'evil.mjs',
        },
      ],
      recipes: [{ id: 'recipe.evil', name: 'Evil', steps: [{ plugin: 'evil.plugin' }] }],
    };
    await writeFile(path.join(dir, 'catalog.json'), canonicalJson(attackerCatalog));
    await writeFile(
      path.join(dir, 'catalog.sig'),
      sign(null, Buffer.from(canonicalJson(attackerCatalog), 'utf8'), privateKey).toString(
        'base64',
      ),
    );
    await writeFile(path.join(dir, 'public-key.pem'), attackerKey);
    expect(await run(['recipe', 'export', '--out', 'evil-oci'], io(dir).stream)).toBe(EXIT.ok);

    const untrusted = io(dir);
    expect(
      await run(['recipe', 'verify', '--layout', 'evil-oci', '--json'], untrusted.stream),
    ).toBe(EXIT.gateFailed);
    expect(untrusted.err.join('\n')).toMatch(/does not match the trusted public key/u);

    const trusted = io(dir);
    expect(
      await run(
        ['recipe', 'verify', '--layout', 'evil-oci', '--public-key', 'public-key.pem', '--json'],
        trusted.stream,
      ),
    ).toBe(EXIT.ok);
  });

  it('refuses a tampered layout blob, mixing layout with files, and an export with no out', async () => {
    const dir = await tempDir();
    await writeFixture(dir);
    const exported = io(dir);
    expect(await run(['recipe', 'export', '--out', 'oci'], exported.stream)).toBe(EXIT.ok);
    const index = JSON.parse(await readFile(path.join(dir, 'oci', 'index.json'), 'utf8')) as {
      manifests: Array<{ digest: string }>;
    };
    const manifestPath = path.join(
      dir,
      'oci',
      'blobs',
      'sha256',
      index.manifests[0]!.digest.slice('sha256:'.length),
    );
    const parsedManifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
      layers: Array<{ digest: string; size: number }>;
    };
    const layerPath = path.join(
      dir,
      'oci',
      'blobs',
      'sha256',
      parsedManifest.layers[0]!.digest.slice('sha256:'.length),
    );
    await writeFile(layerPath, Buffer.concat([await readFile(layerPath), Buffer.from(' ')]));
    const tampered = io(dir);
    expect(await run(['recipe', 'verify', '--layout', 'oci'], tampered.stream)).toBe(
      EXIT.gateFailed,
    );
    expect(tampered.err.join('\n')).toMatch(/digest does not match/u);

    const mixed = io(dir);
    expect(
      await run(['recipe', 'verify', '--layout', 'oci', '--catalog', 'catalog.json'], mixed.stream),
    ).toBe(EXIT.usage);
    expect(mixed.err.join('\n')).toMatch(/not both/u);
    expect(await run(['recipe', 'export'], io(dir).stream)).toBe(EXIT.usage);
  });
});
