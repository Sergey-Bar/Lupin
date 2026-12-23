// @ts-nocheck
import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.js';

/**
 * Mutation runs exclude the source-scanning guard tests: Stryker rewrites source files with
 * mutant switches in place, so tests that read those files as text see the instrumented
 * form and report false failures. Behavioural suites stay in the mutation run.
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/src/authz-matrix.test.ts',
        '**/src/errors/error-surface.test.ts',
        '**/src/execution/event-batch-writes.test.ts',
        '**/src/execution/maturity.test.ts',
        '**/src/execution/runner-lifecycle.drizzle.test.ts',
        '**/src/infrastructure/vault-crypto.test.ts',
        '**/src/startup-environment.test.ts',
        '**/src/routes/agents.test.ts',
        '**/src/routes/rate-limit-contract.test.ts',
        '**/src/routes/workspace-isolation.test.ts',
      ],
    },
  }),
);
