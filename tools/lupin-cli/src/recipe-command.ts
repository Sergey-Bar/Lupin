import { createHash, createPublicKey, verify } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOptions } from './args.js';
import { canonicalJson } from './canonical-json.js';
import type { Io } from './commands.js';
import { CliError, EXIT, usage, type ExitCode } from './errors.js';
import { readRecipeLayout, writeRecipeLayout } from './recipe-layout.js';

export { canonicalJson };

/**
 * `lupin recipe verify` and `lupin recipe add` — signed plugin/recipe catalog verification
 * without a Lupin connection.
 *
 * Like `proof verify`, the CLI is dependency-free and carries its own canonical JSON rather
 * than importing `@lupin/plugin-sdk`. The two canonical forms are pinned to the shipped
 * catalog in `recipe-command.test.ts`; a change to one has to change both or the shipped
 * catalog stops verifying here. The verifier refuses an unsigned/tampered catalog, unknown
 * permissions and a recipe that names a plugin absent from the catalog.
 */
export const CATALOG_VERSION = 1 as const;

export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
  'artifact:read',
  'artifact:write',
  'github:checks:read',
  'github:checks:write',
  'metrics:write',
]);

export interface CatalogPlugin {
  id: string;
  name: string;
  version: string;
  permissions: string[];
  entry: string;
}

export interface CatalogStep {
  plugin: string;
  action?: string;
}

export interface CatalogRecipe {
  id: string;
  name?: string;
  steps: CatalogStep[];
}

export interface PluginCatalog {
  version: typeof CATALOG_VERSION;
  plugins: CatalogPlugin[];
  recipes: CatalogRecipe[];
}

export interface InstalledRecipe {
  id: string;
  name: string | null;
  installedAt: string;
  catalogDigest: string;
  plugins: CatalogPlugin[];
  steps: CatalogStep[];
}

interface InstallFile {
  version: 1;
  recipes: InstalledRecipe[];
}

/** Canonical JSON: sorted object keys, array order kept, no whitespace. */
export function verifyCatalogSignature(
  catalog: unknown,
  signature: string,
  publicKeyPem: string,
): boolean {
  try {
    const key = createPublicKey(publicKeyPem);
    return verify(
      null,
      Buffer.from(canonicalJson(catalog), 'utf8'),
      key,
      Buffer.from(signature.trim(), 'base64'),
    );
  } catch {
    return false;
  }
}

function recordOf(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CliError(`${what} must be a JSON object`, EXIT.gateFailed);
  }
  return value as Record<string, unknown>;
}

function textField(record: Record<string, unknown>, key: string, what: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new CliError(`${what} needs a non-empty ${key}`, EXIT.gateFailed);
  }
  return value;
}

function pluginsOf(catalog: Record<string, unknown>): CatalogPlugin[] {
  const raw = catalog.plugins;
  if (!Array.isArray(raw)) throw new CliError('The catalog needs a plugins array', EXIT.gateFailed);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const what = `Plugin ${String(index)}`;
    const plugin = recordOf(entry, what);
    const id = textField(plugin, 'id', what);
    if (seen.has(id)) throw new CliError(`Duplicate plugin id: ${id}`, EXIT.gateFailed);
    seen.add(id);
    const permissionsRaw = plugin.permissions;
    const permissions = Array.isArray(permissionsRaw)
      ? permissionsRaw.map((permission) => {
          if (typeof permission !== 'string') {
            throw new CliError(`Plugin ${id} has a non-string permission`, EXIT.gateFailed);
          }
          if (!ALLOWED_PERMISSIONS.has(permission)) {
            throw new CliError(`Unknown plugin permission: ${permission}`, EXIT.gateFailed);
          }
          return permission;
        })
      : (() => {
          throw new CliError(`Plugin ${id} needs a permissions array`, EXIT.gateFailed);
        })();
    return {
      id,
      name: textField(plugin, 'name', `Plugin ${id}`),
      version: textField(plugin, 'version', `Plugin ${id}`),
      permissions,
      entry: textField(plugin, 'entry', `Plugin ${id}`),
    };
  });
}

function recipesOf(
  catalog: Record<string, unknown>,
  plugins: readonly CatalogPlugin[],
): CatalogRecipe[] {
  const raw = catalog.recipes;
  if (!Array.isArray(raw)) throw new CliError('The catalog needs a recipes array', EXIT.gateFailed);
  const known = new Set(plugins.map((plugin) => plugin.id));
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const what = `Recipe ${String(index)}`;
    const recipe = recordOf(entry, what);
    const id = textField(recipe, 'id', what);
    if (seen.has(id)) throw new CliError(`Duplicate recipe id: ${id}`, EXIT.gateFailed);
    seen.add(id);
    const rawSteps = recipe.steps;
    if (!Array.isArray(rawSteps)) {
      throw new CliError(`Recipe ${id} needs a steps array`, EXIT.gateFailed);
    }
    const steps = rawSteps.map((value) => {
      const step = recordOf(value, `A step of recipe ${id}`);
      const plugin = textField(step, 'plugin', `A step of recipe ${id}`);
      if (!known.has(plugin)) {
        throw new CliError(`Recipe ${id} names unknown plugin ${plugin}`, EXIT.gateFailed);
      }
      const action = step.action;
      if (action !== undefined && (typeof action !== 'string' || action.trim() === '')) {
        throw new CliError(`A step of recipe ${id} has a non-string action`, EXIT.gateFailed);
      }
      return action === undefined ? { plugin } : { plugin, action };
    });
    const name = recipe.name;
    if (name !== undefined && (typeof name !== 'string' || name.trim() === '')) {
      throw new CliError(`Recipe ${id} has a non-string name`, EXIT.gateFailed);
    }
    return name === undefined ? { id, steps } : { id, name, steps };
  });
}

export function validateCatalog(input: unknown): PluginCatalog {
  const catalog = recordOf(input, 'The catalog');
  if (catalog.version !== CATALOG_VERSION) {
    throw new CliError(
      `Unsupported catalog version: ${String(catalog.version)} (expected ${String(CATALOG_VERSION)})`,
      EXIT.gateFailed,
    );
  }
  const plugins = pluginsOf(catalog);
  const recipes = recipesOf(catalog, plugins);
  return { version: CATALOG_VERSION, plugins, recipes };
}

/** The catalog shipped beside this CLI in the repository/install. */
function shippedCatalogDirectory(): string {
  return path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../packages/plugin-sdk/catalog',
  );
}

/** A stable identifier for a public key, so two spellings of one PEM compare equal. */
function keyFingerprint(publicKeyPem: string, what: string): string {
  let der: Buffer;
  try {
    der = createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`${what} is not a valid public key: ${detail}`, EXIT.gateFailed);
  }
  return `sha256:${createHash('sha256').update(der).digest('hex')}`;
}

async function readText(file: string, what: string): Promise<string> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Could not read ${what} ${file}: ${detail}`, EXIT.gateFailed);
  }
}

interface VerifiedCatalog {
  catalog: PluginCatalog;
  digest: string;
  raw: unknown;
  signature: string;
  publicKeyPem: string;
}

function verifiedFromParts(raw: unknown, signature: string, publicKeyPem: string): VerifiedCatalog {
  if (!verifyCatalogSignature(raw, signature, publicKeyPem)) {
    throw new CliError('The catalog signature did not verify', EXIT.gateFailed);
  }
  const catalog = validateCatalog(raw);
  // The digest covers what was signed — the raw catalog, canonicalised — so the CLI and the
  // plugin SDK agree even if the catalog carries a field this validator ignores.
  const digest = `sha256:${createHash('sha256').update(canonicalJson(raw), 'utf8').digest('hex')}`;
  return { catalog, digest, raw, signature, publicKeyPem };
}

async function trustedPublicKey(io: Io, values: ReadonlyMap<string, string>): Promise<string> {
  const flag = values.get('public-key');
  const file =
    flag === undefined
      ? path.join(shippedCatalogDirectory(), 'public-key.pem')
      : path.resolve(io.cwd, flag);
  return readText(file, 'trusted public key');
}

async function loadVerified(io: Io, values: ReadonlyMap<string, string>): Promise<VerifiedCatalog> {
  const layout = values.get('layout');
  if (layout !== undefined) {
    const fileOption = ['catalog', 'signature'].find((name) => values.has(name));
    if (fileOption !== undefined) {
      throw usage(
        `Use --layout or --${fileOption}, not both: a layout carries the catalog and its signature`,
      );
    }
    const trusted = await trustedPublicKey(io, values);
    const fromLayout = await readRecipeLayout(path.resolve(io.cwd, layout));
    if (
      keyFingerprint(fromLayout.publicKeyPem, 'The layout public key') !==
      keyFingerprint(trusted, 'The trusted public key')
    ) {
      throw new CliError(
        'The layout public key does not match the trusted public key; pass --public-key with the key you trust',
        EXIT.gateFailed,
      );
    }
    return verifiedFromParts(fromLayout.catalog, fromLayout.signature, trusted);
  }
  const explicit = ['catalog', 'signature', 'public-key'].some((name) => values.has(name));
  const cwdCatalog = ['catalog.json', 'catalog.sig', 'public-key.pem'].some((name) =>
    existsSync(path.resolve(io.cwd, name)),
  );
  const base = explicit || cwdCatalog ? io.cwd : shippedCatalogDirectory();
  const fileOf = (name: string, fallback: string): string => {
    const value = values.get(name);
    return value === undefined ? path.resolve(base, fallback) : path.resolve(io.cwd, value);
  };
  const catalogPath = fileOf('catalog', 'catalog.json');
  const signaturePath = fileOf('signature', 'catalog.sig');
  const publicKeyPath = fileOf('public-key', 'public-key.pem');
  const raw = await readText(catalogPath, 'catalog');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`The catalog is not valid JSON: ${detail}`, EXIT.gateFailed);
  }
  const signature = await readText(signaturePath, 'signature');
  const publicKeyPem = await readText(publicKeyPath, 'public key');
  return verifiedFromParts(parsed, signature, publicKeyPem);
}

function jsonOut(io: Io, value: unknown): void {
  io.out(JSON.stringify(value, null, 2));
}

async function verifyCommand(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, {
    values: ['catalog', 'signature', 'public-key', 'layout'],
    switches: ['json'],
  });
  const { catalog, digest } = await loadVerified(io, parsed.values);
  if (parsed.switches.has('json')) {
    jsonOut(io, {
      valid: true,
      catalogDigest: digest,
      plugins: catalog.plugins.length,
      recipes: catalog.recipes.length,
      catalog,
    });
  } else {
    io.out(
      `Catalog valid: ${String(catalog.plugins.length)} plugins, ${String(
        catalog.recipes.length,
      )} recipes (${digest})`,
    );
  }
  return EXIT.ok;
}

function recipeIdOf(argv: readonly string[]): { id: string | undefined; rest: string[] } {
  const [first, ...rest] = argv;
  if (first !== undefined && !first.startsWith('--')) return { id: first.trim(), rest };
  return { id: undefined, rest: [...argv] };
}

async function readInstallFile(file: string, what: string): Promise<InstallFile> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === 'ENOENT') return { version: 1, recipes: [] };
    const detail = error instanceof Error ? error.message : String(error);
    throw new CliError(`Could not read ${what} ${file}: ${detail}`, EXIT.gateFailed);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CliError(`${what} ${file} is not valid JSON`, EXIT.gateFailed);
  }
  const record = recordOf(parsed, what);
  if (record.version !== 1 || !Array.isArray(record.recipes)) {
    throw new CliError(`${what} ${file} is not a Lupin recipe file`, EXIT.gateFailed);
  }
  const recipes = record.recipes.map((entry, index) => {
    const recipe = recordOf(entry, `Installed recipe ${String(index)} in ${file}`);
    return {
      id: textField(recipe, 'id', `Installed recipe ${String(index)} in ${file}`),
      name: typeof recipe.name === 'string' ? recipe.name : null,
      installedAt: textField(recipe, 'installedAt', `Installed recipe in ${file}`),
      catalogDigest: textField(recipe, 'catalogDigest', `Installed recipe in ${file}`),
      plugins: (Array.isArray(recipe.plugins) ? recipe.plugins : []) as CatalogPlugin[],
      steps: (Array.isArray(recipe.steps) ? recipe.steps : []) as CatalogStep[],
    };
  });
  return { version: 1, recipes };
}

async function addCommand(argv: readonly string[], io: Io): Promise<ExitCode> {
  const { id: positional, rest } = recipeIdOf(argv);
  const parsed = parseOptions(rest, {
    values: ['recipe', 'catalog', 'signature', 'public-key', 'layout', 'out'],
    switches: ['json'],
  });
  const id = positional ?? parsed.values.get('recipe');
  if (id === undefined || id === '') throw usage('recipe add needs a recipe id');
  const { catalog, digest } = await loadVerified(io, parsed.values);
  const recipe = catalog.recipes.find((entry) => entry.id === id);
  if (recipe === undefined) {
    throw new CliError(`Unknown recipe: ${id}`, EXIT.gateFailed);
  }
  const pluginIds = [...new Set(recipe.steps.map((step) => step.plugin))];
  const plugins = pluginIds.map((pluginId) => {
    const plugin = catalog.plugins.find((entry) => entry.id === pluginId);
    if (plugin === undefined) {
      throw new CliError(`Recipe ${id} names unknown plugin ${pluginId}`, EXIT.gateFailed);
    }
    return plugin;
  });
  const outPath = path.resolve(
    io.cwd,
    parsed.values.get('out') ?? path.join('.lupin', 'recipes.json'),
  );
  const file = await readInstallFile(outPath, 'Recipe install file');
  const installed: InstalledRecipe = {
    id: recipe.id,
    name: recipe.name ?? null,
    installedAt: io.now().toISOString(),
    catalogDigest: digest,
    plugins,
    steps: recipe.steps,
  };
  const next: InstallFile = {
    version: 1,
    recipes: [...file.recipes.filter((entry) => entry.id !== recipe.id), installed],
  };
  await mkdir(path.dirname(outPath), { recursive: true });
  const temporary = `${outPath}.${String(process.pid)}.tmp`;
  await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  await rename(temporary, outPath);
  if (parsed.switches.has('json')) {
    jsonOut(io, installed);
  } else {
    io.out(
      `Installed recipe ${recipe.id} into ${path.relative(io.cwd, outPath).replace(/\\/gu, '/')}`,
    );
  }
  return EXIT.ok;
}

/** `lupin recipe verify|add` — verify a signed catalog offline and install one recipe. */
async function exportCommand(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, {
    values: ['catalog', 'signature', 'public-key', 'layout', 'out'],
    switches: ['json'],
  });
  const out = parsed.values.get('out');
  if (out === undefined || out.trim() === '') throw usage('recipe export needs --out <layout-dir>');
  const verified = await loadVerified(io, parsed.values);
  const layoutDirectory = path.resolve(io.cwd, out);
  const written = await writeRecipeLayout(layoutDirectory, {
    catalog: verified.raw,
    signature: verified.signature,
    publicKeyPem: verified.publicKeyPem,
  });
  const relative = path.relative(io.cwd, layoutDirectory).replace(/\\/gu, '/');
  if (parsed.switches.has('json')) {
    jsonOut(io, {
      layout: relative === '' ? '.' : relative,
      manifestDigest: written.manifestDigest,
      layerDigest: written.layerDigest,
      catalogDigest: verified.digest,
    });
  } else {
    io.out(
      `Exported catalog layout to ${relative === '' ? '.' : relative} (${written.manifestDigest})`,
    );
  }
  return EXIT.ok;
}

export async function recipe(argv: readonly string[], io: Io): Promise<ExitCode> {
  const [subcommand, ...rest] = argv;
  if (subcommand === 'verify') return verifyCommand(rest, io);
  if (subcommand === 'add') return addCommand(rest, io);
  if (subcommand === 'export') return exportCommand(rest, io);
  if (subcommand === undefined) {
    throw usage('recipe needs a subcommand: verify, add or export');
  }
  throw usage(`Unknown recipe subcommand: ${subcommand}`);
}
