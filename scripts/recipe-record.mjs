#!/usr/bin/env node
/**
 * Record one recipe run as evidence (QA OS T0.2 / T0.3).
 *
 *   node scripts/recipe-record.mjs <recipe-id> [<recipe-id> ...]
 *
 * The runner executes the recipe against `tests/fixtures/qa-os/<recipe>`, and a passing run
 * writes `docs/quality/recipe-recordings/<recipe>.json` plus the report it produced. The
 * matrix audit reads the recording, and `apps/runner/src/recipe-replay.test.ts` reruns it
 * under Docker. A failing run writes nothing and exits non-zero — "recorded" is not a word for
 * "attempted".
 *
 * This is a **writer**, deliberately `never-in-ci`: a workflow that regenerated a recording
 * would make the evidence agree with the tree instead of with the tool.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * The recipe fields this writer reads.
 *
 * @typedef {object} CatalogRecipe
 * @property {string} id
 * @property {string|null} image
 * @property {string|null} reportFormat
 * @property {string} [version]
 * @property {readonly string[]} [suite]
 * @property {readonly string[]} argv
 * @property {string} network
 */
/** @typedef {{ status: string, error?: { message?: string }, stdout: string, stderr: string, resultPath: string }} RunResult */
/** @typedef {{ parse: (value: unknown) => unknown }} RecordingSchema */

const root = resolve(import.meta.dirname, '..');
const distUrl = (/** @type {string} */ path) => pathToFileURL(join(root, path)).href;

// The built packages, loaded at run time rather than by a static import: `pnpm typecheck`
// runs this file before any package is built, so a static specifier into `dist/` is a
// module TypeScript cannot find on a clean checkout. This script is `never-in-ci`.
const { TOOL_RECIPES, RecipeRecordingSchema } =
  /** @type {{ TOOL_RECIPES: readonly CatalogRecipe[], RecipeRecordingSchema: RecordingSchema }} */ (
    await import(distUrl('packages/shared-contracts/dist/index.js'))
  );
const { ContainerBackend } =
  /** @type {{ ContainerBackend: new (options: { solo: boolean, networks?: Record<string, string> }) => object }} */ (
    await import(distUrl('apps/runner/dist/backends/container-backend.js'))
  );
const { executeRecipe } = /** @type {{ executeRecipe: (run: object) => Promise<RunResult> }} */ (
  await import(distUrl('apps/runner/dist/recipe-executor.js'))
);
const recordings = join(root, 'docs', 'quality', 'recipe-recordings');
const ids = process.argv.slice(2);

if (ids.length === 0) {
  console.error('usage: node scripts/recipe-record.mjs <recipe-id> [<recipe-id> ...]');
  process.exit(2);
}

const dockerVersion = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
  encoding: 'utf8',
});
if (dockerVersion.status !== 0) {
  console.error(`A Docker daemon is required to record a recipe:\n${dockerVersion.stderr ?? ''}`);
  process.exit(2);
}

const backend = new ContainerBackend({
  solo: false,
  networks: { 'egress-allowlist': process.env.LUPIN_EGRESS_NETWORK ?? 'bridge' },
});

/** The fixture a recipe runs against; `alpine-smoke` mounts nothing and uses the root. */
/** @param {string} id */
function fixtureFor(id) {
  const dedicated = join(root, 'tests', 'fixtures', 'qa-os', id);
  return existsSync(dedicated) ? dedicated : join(root, 'tests', 'fixtures', 'qa-os');
}

/** The digest and byte length of a file. */
/** @param {string} path */
async function digestOf(path) {
  const bytes = await readFile(path);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.byteLength };
}

let failed = false;
for (const id of ids) {
  const recipe = TOOL_RECIPES.find((candidate) => candidate.id === id);
  if (recipe === undefined) {
    console.error(`${id}: the catalog carries no such recipe`);
    failed = true;
    continue;
  }
  const fixture = fixtureFor(id);
  if (!existsSync(fixture)) {
    console.error(`${id}: fixture ${fixture} does not exist`);
    failed = true;
    continue;
  }
  const work = await mkdtemp(join(tmpdir(), `lupin-record-${id}-`));
  const cache = join(root, 'local', 'recipe-cache', id);
  await mkdir(cache, { recursive: true });
  const started = Date.now();
  /** @type {Record<string, string>} */
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  const result = await executeRecipe({
    recipe,
    jobId: `record-${id}`,
    workspacePath: fixture,
    artifactsPath: join(work, 'out'),
    cachePath: cache,
    backend,
    solo: false,
    env,
    signal: new AbortController().signal,
  });
  if (result.status !== 'passed') {
    console.error(`${id}: ${result.status}: ${result.error?.message ?? 'no error message'}`);
    console.error(result.stderr.slice(-2_000));
    failed = true;
    continue;
  }
  const resultJson = JSON.parse(await readFile(join(work, 'out', 'result.json'), 'utf8'));
  let report = null;
  if (recipe.reportFormat !== null) {
    if (result.resultPath === '') {
      console.error(`${id}: promised ${recipe.reportFormat} but produced no report`);
      failed = true;
      continue;
    }
    const destination = join(recordings, 'reports', id, basename(result.resultPath));
    await mkdir(join(recordings, 'reports', id), { recursive: true });
    await cp(result.resultPath, destination);
    report = { file: relativePosix(root, destination), ...(await digestOf(destination)) };
  }
  const recording = {
    recipeId: id,
    recordedAt: new Date().toISOString(),
    host: { platform: process.platform, arch: process.arch, docker: dockerVersion.stdout.trim() },
    image: recipe.image,
    version: recipe.version ?? null,
    fixture: relativePosix(root, fixture),
    argv: recipe.suite ?? recipe.argv,
    network: recipe.network,
    exitCode: resultJson.exitCode,
    status: result.status,
    durationMs: Date.now() - started,
    report,
    stdout: {
      sha256: createHash('sha256').update(result.stdout).digest('hex'),
      bytes: Buffer.byteLength(result.stdout),
    },
    stderr: {
      sha256: createHash('sha256').update(result.stderr).digest('hex'),
      bytes: Buffer.byteLength(result.stderr),
    },
  };
  const parsed = RecipeRecordingSchema.parse(recording);
  await mkdir(recordings, { recursive: true });
  await writeFile(join(recordings, `${id}.json`), `${JSON.stringify(parsed, null, 2)}\n`);
  console.log(`${id}: recorded ${result.status} in ${String(recording.durationMs)} ms`);
}

/** A repository-relative path with forward slashes, so the evidence is platform-neutral. */
/** @param {string} from @param {string} to */
function relativePosix(from, to) {
  return resolve(to)
    .slice(resolve(from).length + 1)
    .replaceAll('\\', '/');
}

process.exit(failed ? 1 : 0);
