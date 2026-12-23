// @ts-check
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
/**
 * StrykerJS configuration shared by the five core packages (see MUTATION_PACKAGES in
 * `scripts/lib/mutation-ratchet.mjs`). `scripts/mutation.mjs` runs it with the package
 * directory as the working directory, so every glob below is relative to that package.
 *
 * `inPlace: true`, on purpose: each package's `vitest.config.ts` imports
 * `../../.config/vitest.shared.js`, and Stryker's default sandbox copies the package to
 * `.stryker-tmp/sandbox-*`, two directories deeper, where that import does not resolve.
 * Stryker restores the mutated files itself; a killed run is repaired with `git checkout`.
 *
 * `coverageAnalysis: perTest` runs only the tests that cover a mutant. Incremental mode
 * is off, so a CI run measures the whole package rather than trusting a stale file.
 *
 * Nothing is excluded to raise a score. A `// Stryker disable` in source needs a written
 * reason beside it.
 *
 * @type {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
const packageMutationConfig = path.resolve(process.cwd(), 'vitest.mutation.config.ts');
const shardMutate = process.env['LUPIN_MUTATION_MUTATE'];
const mutate =
  shardMutate !== undefined && shardMutate.trim() !== ''
    ? shardMutate
        .split('\n')
        .map((entry) => entry.trim())
        .filter((entry) => entry !== '')
    : [
        'src/**/*.ts',
        '!src/**/*.test.ts',
        '!src/**/*.d.ts',
        // Test fixtures and support are test code, not code under test.
        '!src/**/test-support/**',
        '!src/**/__tests__/**',
      ];

export default {
  testRunner: 'vitest',
  // Packages whose suite contains source-scanning guards use a mutation-only Vitest config
  // that leaves those guards off the instrumented tree.
  ...(existsSync(packageMutationConfig)
    ? { vitest: { configFile: packageMutationConfig, related: false } }
    : {}),
  // Stryker discovers `@stryker-mutator/*` plugins from the working directory, which is a
  // package that (correctly) does not depend on it. Resolve from this file instead - the
  // root `node_modules` - and pass the path in, or pnpm's isolated tree hides the runner.
  plugins: [fileURLToPath(import.meta.resolve('@stryker-mutator/vitest-runner'))],
  inPlace: true,
  coverageAnalysis: 'perTest',
  incremental: false,
  mutate,
  reporters: ['json', 'clear-text', 'progress'],
  jsonReporter: {
    fileName: process.env['LUPIN_MUTATION_REPORT'] ?? 'reports/mutation/mutation.json',
  },
  tempDirName: '.stryker-tmp',
  cleanTempDir: true,
  timeoutMS: 10000,
  timeoutFactor: 2,
  dryRunTimeoutMinutes: 180,
  // Default 4; the API run can override this to use more of the reference host.
  concurrency: Number(process.env['LUPIN_MUTATION_CONCURRENCY'] ?? 4) || 4,
  // Static mutants are module-level code — an enum table, a literal catalog, a default
  // object — and the Vitest runner cannot attribute them per test: with
  // `coverageAnalysis: perTest` they report `coveredBy: []`, and on 2026-12-16 **961 of
  // them reported `testsCompleted: 0`**: no test ran, and Stryker recorded each as
  // `Survived`. `packages/shared-contracts/src/tool-catalog.ts` alone contributed 878,
  // and a manual mutation of it (`timeoutSec: 1800` → `1801`) fails
  // `tool-catalog.test.ts`'s golden comparison, so the tests are effective and the
  // harness never asked them. Counting those as misses charges the score for a runner
  // defect (ledger MNT-216 extends MNT-90) and cannot be repaired by writing tests.
  //
  // `ignoreStatic: true` is the honest measurement available: the score reports the
  // mutants a test actually exercised. It is not a way to lower the bar — 3,710 static
  // mutants were killed and their evidence leaves the ratio with the rest — and the
  // floor stays where it was recorded. The condition to flip this back is a runner that
  // reports `testsCompleted > 0` for a static mutant, which the row names.
  ignoreStatic: true,
};
