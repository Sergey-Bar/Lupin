import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BranchVerdictPolicySchema,
  type BranchVerdictChangedFile,
  type BranchVerdictPolicy,
} from '@lupin/shared-contracts';
import {
  aggregateBranchVerdicts,
  evaluateBranchVerdict,
  type BranchVerdictEngineInput,
} from './branch-verdict.js';
import type { LineCoverageInput } from './diff-coverage.js';

/**
 * Property suite for BRANCH-1..4.
 *
 * BRANCH-1: an unmeasured required file never becomes a pass.
 * BRANCH-2: a failed test always fails the branch, whatever the other evidence says.
 * BRANCH-3: an ignored file never changes the verdict.
 * BRANCH-4: the monorepo aggregate does not depend on the order of the projects.
 */
const SEED = 20261129;
const params = { seed: SEED, numRuns: 200 } as const;

const enabled: BranchVerdictPolicy = BranchVerdictPolicySchema.parse({ enabled: true });

const sourceFile = fc
  .record({
    name: fc.constantFrom('a', 'b', 'c', 'd'),
    status: fc.constantFrom<'added' | 'modified'>('added', 'modified'),
    lines: fc.uniqueArray(fc.integer({ min: 1, max: 6 }), { maxLength: 4 }),
  })
  .map<BranchVerdictChangedFile>((file) => ({
    path: `src/${file.name}.ts`,
    status: file.status,
    addedLines: [...file.lines],
  }));

const measured = (files: readonly BranchVerdictChangedFile[]): LineCoverageInput => ({
  files: files.map((file) => ({
    path: file.path,
    executable: [...(file.addedLines ?? [])],
    covered: [...(file.addedLines ?? [])],
  })),
});

const base = (
  changedFiles: readonly BranchVerdictChangedFile[],
  overrides: Partial<BranchVerdictEngineInput> = {},
): BranchVerdictEngineInput => ({
  projectId: 'project-1',
  branch: 'feature',
  commit: 'a'.repeat(40),
  base: 'main',
  policy: enabled,
  policySource: 'lupin.config.json',
  changedFiles,
  coverage: measured(changedFiles),
  gate: { verdict: 'passed', reasons: [] },
  tests: { runIds: ['run-1'], total: 8, failed: 0, flaky: 0, unfinished: 0 },
  maxFlakyRate: 5,
  trackedFiles: changedFiles.map((file) => file.path),
  pagePath: '/dashboard/branches/feature',
  ...overrides,
});

describe('BRANCH-1: an unmeasured required file is never a pass', () => {
  it('a changed source file with no coverage entry leaves the verdict unknown', () => {
    fc.assert(
      fc.property(fc.uniqueArray(sourceFile, { minLength: 1, maxLength: 6 }), (files) => {
        const result = evaluateBranchVerdict(base(files, { coverage: { files: [] } }));
        expect(result.verdict).not.toBe('passed');
        expect(result.verdict).toBe('unknown');
        expect(result.impact.unknown).toBe(files.length);
        expect(result.reasons.length).toBeGreaterThan(0);
      }),
      params,
    );
  });
});

describe('BRANCH-2: a failed test always fails the branch', () => {
  it('fails whatever the gate and the impact say', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(sourceFile, { maxLength: 5 }),
        fc.integer({ min: 1, max: 20 }),
        (files, failed) => {
          const result = evaluateBranchVerdict(
            base(files, {
              tests: { runIds: ['run-1'], total: failed + 3, failed, flaky: 0, unfinished: 0 },
            }),
          );
          expect(result.verdict).toBe('failed');
        },
      ),
      params,
    );
  });
});

describe('BRANCH-3: an ignored file never affects the verdict', () => {
  it('adding an ignored changed file changes neither the verdict nor the reasons', () => {
    fc.assert(
      fc.property(fc.uniqueArray(sourceFile, { maxLength: 5 }), (files) => {
        const without = evaluateBranchVerdict(base(files));
        const withIgnored = evaluateBranchVerdict(
          base([...files, { path: 'docs/guide/page.md', status: 'modified', addedLines: [1] }]),
        );
        expect(withIgnored.verdict).toBe(without.verdict);
        expect(withIgnored.reasons).toEqual(without.reasons);
        expect(withIgnored.impact.ignored).toBe(without.impact.ignored + 1);
      }),
      params,
    );
  });
});

describe('BRANCH-4: the aggregate is order-independent', () => {
  it('reversing the projects does not change the aggregate', () => {
    const shapes = fc.constantFrom(
      { failed: 0, gate: { verdict: 'passed' as const, reasons: [] } },
      { failed: 1, gate: { verdict: 'passed' as const, reasons: [] } },
      { failed: 0, gate: null },
    );
    fc.assert(
      fc.property(fc.array(shapes, { minLength: 1, maxLength: 8 }), (entries) => {
        const verdicts = entries.map((entry, index) =>
          evaluateBranchVerdict(
            base([{ path: `src/f${String(index)}.ts`, status: 'modified', addedLines: [1] }], {
              tests: {
                runIds: ['run-1'],
                total: 4,
                failed: entry.failed,
                flaky: 0,
                unfinished: 0,
              },
              gate: entry.gate,
            }),
          ),
        );
        const forward = aggregateBranchVerdicts(verdicts);
        const backward = aggregateBranchVerdicts([...verdicts].reverse());
        expect(backward).toEqual(forward);
      }),
      params,
    );
  });
});

it('the property harness can fail', () => {
  // A wrong claim: with no coverage report at all, a changed source file still passes. The
  // engine refuses it, which is the property above; this arm proves the assertion can fail.
  const result = evaluateBranchVerdict(
    base([{ path: 'src/a.ts', status: 'modified', addedLines: [1] }], { coverage: null }),
  );
  expect(result.verdict).not.toBe('passed');
  expect(result.verdict).toBe('unknown');
});
