/**
 * `pnpm mutation`: runs StrykerJS once per core package and leaves
 * `<package>/reports/mutation/mutation.json` for `pnpm mutation:ratchet`.
 *
 *   node scripts/mutation.mjs [packages/auth ...]   (default: all recorded targets)
 *   node scripts/mutation.mjs apps/api              (one application, for its own job)
 *
 * Tier: nightly. Stryker runs in place (`inPlace: true`, see `.config/stryker.config.mjs`)
 * because each package's Vitest config imports `../../.config/vitest.shared.js`, which a
 * copied sandbox would break. Exits non-zero if any package's run fails; a package that
 * produced no report is then reported by the ratchet rather than skipped here.
 *
 * The default target is every recorded package (`MUTATION_PACKAGES`, including the worker
 * whose measured 76.96 is now ratcheted). The API is accepted by name only
 * (`MUTATION_APP_PACKAGES`), so `pnpm mutation` cannot start the multi-hour app run by
 * accident, and an app score is measured before it is allowed to gate anything (ledger
 * `MNT-205`): its dry run still fails on a runner-relative path, so `pnpm mutation apps/api`
 * is manual until the split-by-directory job fixes both.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUTATION_APP_PACKAGES, MUTATION_PACKAGES } from './lib/mutation-ratchet.mjs';
import { parseShardArguments, shardFiles } from './lib/mutation-shards.mjs';
import { strykerEnvironment } from './lib/mutation-environment.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let parsedArguments;
try {
  parsedArguments = parseShardArguments(process.argv.slice(2));
} catch (failure) {
  console.error(failure instanceof Error ? failure.message : String(failure));
  process.exit(2);
}
const requested = parsedArguments.rest;
const shard = parsedArguments.shard;
const known = [...MUTATION_PACKAGES, ...MUTATION_APP_PACKAGES];
const unknown = requested.filter((name) => !known.includes(name));
if (unknown.length > 0) {
  console.error(`Not a mutation target: ${unknown.join(', ')}. Known: ${known.join(', ')}`);
  process.exit(2);
}
const targets = requested.length > 0 ? requested : [...MUTATION_PACKAGES];
const stryker = path.join(root, 'node_modules', '@stryker-mutator', 'core', 'bin', 'stryker.js');
// Packages import `@lupin/shared-contracts` through its `dist/` entry. Without a build
// those test files fail to load and Stryker reports their mutants as NoCoverage instead of
// failing - a score that quietly measures less than the suite. Refuse to run unbuilt.
const builtEntry = path.join(root, 'packages', 'shared-contracts', 'dist', 'index.js');
if (!existsSync(builtEntry)) {
  console.error(
    'packages/shared-contracts/dist is missing. Run `pnpm build` before `pnpm mutation`.',
  );
  process.exit(2);
}
const config = path.join(root, '.config', 'stryker.config.mjs');

/**
 * Every `.ts` source file a package's mutation config targets, relative to that package.
 *
 * @param {string} packageRoot
 * @returns {string[]}
 */
function sourceFiles(packageRoot) {
  const sourceRoot = path.join(packageRoot, 'src');
  /** @type {string[]} */
  const files = [];
  if (!existsSync(sourceRoot)) return files;
  /** @param {string} directory */
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'test-support' || entry.name === '__tests__') continue;
        walk(full);
      } else if (
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.test.ts') &&
        !entry.name.endsWith('.d.ts')
      ) {
        files.push(path.relative(packageRoot, full).replaceAll('\\', '/'));
      }
    }
  };
  walk(sourceRoot);
  return files;
}

let failed = false;
for (const name of targets) {
  console.log(`\n=== mutation: ${name} ===`);
  const packageRoot = path.join(root, name);
  const env = { ...process.env };
  if (shard !== null) {
    const files = shardFiles(sourceFiles(packageRoot), shard);
    if (files.length === 0) {
      console.error(
        `No source files assigned to shard ${String(shard.index)}/${String(shard.count)} of ${name}`,
      );
      failed = true;
      continue;
    }
    mkdirSync(path.join(packageRoot, 'reports', 'mutation', 'shards'), { recursive: true });
    env['LUPIN_MUTATION_MUTATE'] = files.join('\n');
    env['LUPIN_MUTATION_REPORT'] =
      `reports/mutation/shards/shard-${String(shard.index)}-of-${String(shard.count)}.json`;
    console.log(
      `shard ${String(shard.index)}/${String(shard.count)}: ${String(files.length)} source file(s)`,
    );
  }
  const result = spawnSync(process.execPath, [stryker, 'run', config], {
    cwd: packageRoot,
    stdio: 'inherit',
    env: strykerEnvironment(env),
  });
  if (result.status !== 0) {
    console.error(`stryker exited ${String(result.status)} for ${name}`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
