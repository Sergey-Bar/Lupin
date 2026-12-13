import { describe, expect, it } from 'vitest';
import {
  BranchVerdictPolicySchema,
  BranchVerdictSchema,
  type BranchVerdictChangedFile,
  type BranchVerdictPolicy,
} from '@lupin/shared-contracts';
import {
  aggregateBranchVerdicts,
  branchVerdictCheck,
  branchVerdictConclusion,
  branchVerdictPagePath,
  evaluateBranchVerdict,
  isActiveRunState,
  matchGlob,
  type BranchVerdictEngineInput,
} from './branch-verdict.js';
import type { LineCoverageInput } from './diff-coverage.js';

const enabled: BranchVerdictPolicy = BranchVerdictPolicySchema.parse({ enabled: true });
const disabled: BranchVerdictPolicy = BranchVerdictPolicySchema.parse({});

const coverage: LineCoverageInput = {
  files: [{ path: 'src/a.ts', executable: [1, 2, 3], covered: [1, 2, 3] }],
};

function input(overrides: Partial<BranchVerdictEngineInput> = {}): BranchVerdictEngineInput {
  return {
    projectId: 'project-1',
    branch: 'feature',
    commit: 'a'.repeat(40),
    base: 'main',
    policy: enabled,
    policySource: 'lupin.config.json',
    changedFiles: [{ path: 'src/a.ts', status: 'modified', addedLines: [1, 2, 3] }],
    coverage,
    gate: { verdict: 'passed', reasons: [] },
    tests: { runIds: ['run-1'], total: 10, failed: 0, flaky: 0, unfinished: 0 },
    maxFlakyRate: 5,
    trackedFiles: ['src/a.ts', 'src/a.test.ts'],
    pagePath: branchVerdictPagePath('feature', 'a'.repeat(40)),
    ...overrides,
  };
}

describe('evaluateBranchVerdict', () => {
  it('passes when the gate passes, the changed lines ran, and every test passed', () => {
    const result = evaluateBranchVerdict(input());
    expect(result.verdict).toBe('passed');
    expect(result.reasons).toEqual([]);
    expect(result.impact.files[0]?.state).toBe('covered');
    expect(BranchVerdictSchema.parse(result).verdict).toBe('passed');
  });

  it('is not_configured, with the enabling sentence, when the policy is off', () => {
    const result = evaluateBranchVerdict(
      input({ policy: disabled, policySource: 'installation-default' }),
    );
    expect(result.verdict).toBe('not_configured');
    expect(result.reasons[0]).toMatch(/health\.branchVerdict\.enabled/u);
    expect(result.policy.source).toBe('installation-default');
    expect(result.pending).toBe(false);
  });

  it('is unknown and pending while a head run is unfinished', () => {
    const result = evaluateBranchVerdict(
      input({ tests: { runIds: ['run-1'], total: 4, failed: 0, flaky: 0, unfinished: 1 } }),
    );
    expect(result.verdict).toBe('unknown');
    expect(result.pending).toBe(true);
    expect(result.reasons[0]).toMatch(/not finished/u);
  });

  it('is unknown when no run is recorded on the head', () => {
    const result = evaluateBranchVerdict(
      input({ tests: { runIds: [], total: 0, failed: 0, flaky: 0, unfinished: 0 } }),
    );
    expect(result.verdict).toBe('unknown');
    expect(result.reasons.join(' ')).toMatch(/No test run is recorded/u);
  });

  it('is unknown when the gate was not evaluated', () => {
    const result = evaluateBranchVerdict(input({ gate: null }));
    expect(result.verdict).toBe('unknown');
    expect(result.reasons.join(' ')).toMatch(/gate has no result/u);
  });

  it('fails when the gate failed, carrying the gate’s own reasons', () => {
    const result = evaluateBranchVerdict(
      input({ gate: { verdict: 'failed', reasons: ['a critical finding was added'] } }),
    );
    expect(result.verdict).toBe('failed');
    expect(result.reasons).toContain('a critical finding was added');
  });

  it('fails when a test failed', () => {
    const result = evaluateBranchVerdict(
      input({ tests: { runIds: ['run-1'], total: 10, failed: 2, flaky: 0, unfinished: 0 } }),
    );
    expect(result.verdict).toBe('failed');
    expect(result.reasons.join(' ')).toMatch(/2 failing tests/u);
  });

  it('fails when the flaky rate is over the policy’s allowance', () => {
    const result = evaluateBranchVerdict(
      input({ tests: { runIds: ['run-1'], total: 10, failed: 0, flaky: 3, unfinished: 0 } }),
    );
    expect(result.verdict).toBe('failed');
    expect(result.tests.flakyRate).toBeCloseTo(30);
    expect(result.reasons.join(' ')).toMatch(/policy allows 5%/u);
  });

  it('is unknown, naming the path, when a changed source file has no coverage entry', () => {
    const result = evaluateBranchVerdict(
      input({
        coverage: { files: [{ path: 'src/other.ts', executable: [1], covered: [1] }] },
      }),
    );
    expect(result.verdict).toBe('unknown');
    expect(result.impact.files[0]?.state).toBe('unknown');
    expect(result.reasons.join(' ')).toMatch(/src\/a\.ts/u);
  });

  it('lists a named test for an unmeasured file without claiming it as coverage', () => {
    const result = evaluateBranchVerdict(input({ coverage: { files: [] } }));
    expect(result.impact.files[0]?.state).toBe('unknown');
    expect(result.impact.files[0]?.tests).toEqual([
      { id: 'src/a.test.ts', path: 'src/a.test.ts', source: 'named' },
    ]);
  });

  it('passes an advisory policy over an unmeasured file, because impact is not required', () => {
    const advisory: BranchVerdictPolicy = BranchVerdictPolicySchema.parse({
      enabled: true,
      impact: { mode: 'advisory' },
    });
    const result = evaluateBranchVerdict(input({ policy: advisory, coverage: { files: [] } }));
    expect(result.verdict).toBe('passed');
    expect(result.impact.required).toBe(false);
    expect(result.github.checkRun).toBeNull();
  });

  it('does not require coverage for a deleted, test, documentation or ignored file', () => {
    const ignored: BranchVerdictPolicy = BranchVerdictPolicySchema.parse({
      enabled: true,
      impact: { ignore: ['generated/**'] },
    });
    const files: BranchVerdictChangedFile[] = [
      { path: 'src/gone.ts', status: 'deleted' },
      { path: 'src/a.test.ts', status: 'modified', addedLines: [1] },
      { path: 'docs/readme.md', status: 'modified', addedLines: [1] },
      { path: 'generated/api.ts', status: 'added', addedLines: [1] },
    ];
    const result = evaluateBranchVerdict(
      input({ policy: ignored, changedFiles: files, coverage: { files: [] } }),
    );
    expect(result.verdict).toBe('passed');
    expect(result.impact.files.map((file) => file.state)).toEqual([
      'not_applicable',
      'not_applicable',
      'not_applicable',
      'not_applicable',
    ]);
    expect(result.impact.ignored).toBe(4);
  });

  it('marks a measured but partly covered file partial, and an untouched one uncovered', () => {
    const result = evaluateBranchVerdict(
      input({
        changedFiles: [
          { path: 'src/a.ts', status: 'modified', addedLines: [1, 2, 9] },
          { path: 'src/a.ts', status: 'modified', addedLines: [9] },
        ],
        coverage: { files: [{ path: 'src/a.ts', executable: [1, 2, 9], covered: [1, 2] }] },
      }),
    );
    const states = result.impact.files.map((file) => file.state);
    expect(states).toContain('partial');
    expect(states).toContain('uncovered');
    expect(result.impact.uncovered).toBe(2);
  });

  it('puts the policy source and a stable hash on the verdict', () => {
    const first = evaluateBranchVerdict(input());
    const second = evaluateBranchVerdict(input());
    expect(first.policy.hash).toBe(second.policy.hash);
    expect(first.policy.hash).toMatch(/^[0-9a-f]{64}$/u);
    expect(
      evaluateBranchVerdict(
        input({ policy: BranchVerdictPolicySchema.parse({ enabled: true, waitTimeoutMs: 5_000 }) }),
      ).policy.hash,
    ).not.toBe(first.policy.hash);
  });

  it('lists no named test without a checkout, and reads a hunk that adds no line', () => {
    const result = evaluateBranchVerdict(
      input({
        trackedFiles: [],
        changedFiles: [{ path: 'src/a.ts', status: 'modified' }],
      }),
    );
    expect(result.impact.files[0]?.tests).toEqual([]);
    expect(result.impact.files[0]?.state).toBe('not_applicable');
    expect(result.verdict).toBe('passed');
  });

  it('fails with a default sentence when the gate failed and gave no reason', () => {
    const result = evaluateBranchVerdict(input({ gate: { verdict: 'failed', reasons: [] } }));
    expect(result.verdict).toBe('failed');
    expect(result.reasons).toContain('The repository gate failed on this branch.');
  });

  it('names a failing test without a run list when the run ids are absent', () => {
    const result = evaluateBranchVerdict(
      input({ tests: { runIds: [], total: 3, failed: 1, flaky: 0, unfinished: 0 } }),
    );
    expect(result.verdict).toBe('failed');
    expect(result.reasons.join(' ')).toMatch(/1 failing test on this commit\./u);
    expect(result.reasons.join(' ')).not.toMatch(/runs:/u);
  });

  it('reports a flaky rate over policy for a single test', () => {
    const result = evaluateBranchVerdict(
      input({ tests: { runIds: ['run-1'], total: 1, failed: 0, flaky: 1, unfinished: 0 } }),
    );
    expect(result.verdict).toBe('failed');
    expect(result.tests.flakyRate).toBe(100);
    expect(result.reasons.join(' ')).toMatch(/of 1 test;/u);
  });

  it('says how many runs have not finished, in the plural', () => {
    const result = evaluateBranchVerdict(
      input({
        tests: { runIds: ['run-1', 'run-2'], total: 6, failed: 0, flaky: 0, unfinished: 2 },
      }),
    );
    expect(result.verdict).toBe('unknown');
    expect(result.pending).toBe(true);
    expect(result.reasons.join(' ')).toMatch(/2 test runs on this commit have not finished/u);
  });
});

describe('branchVerdictConclusion', () => {
  const verdict = (overrides: Partial<ReturnType<typeof evaluateBranchVerdict>> = {}) => ({
    ...evaluateBranchVerdict(input()),
    ...overrides,
  });

  it('is success, failure and neutral for the three settled answers', () => {
    expect(branchVerdictConclusion(verdict(), enabled)).toBe('success');
    expect(
      branchVerdictConclusion(
        verdict({
          verdict: 'failed',
          gate: { verdict: 'failed', reasons: ['x'] },
        }),
        enabled,
      ),
    ).toBe('failure');
    expect(
      branchVerdictConclusion(
        verdict({
          verdict: 'not_configured',
          policy: {
            source: 'installation-default',
            enabled: false,
            valid: true,
            hash: 'a'.repeat(64),
          },
          reasons: ['enable it'],
        }),
        disabled,
      ),
    ).toBe('neutral');
  });

  it('turns an unknown into a failure only while blockOnUnknown is on', () => {
    const unknown = evaluateBranchVerdict(input({ coverage: { files: [] } }));
    expect(branchVerdictConclusion(unknown, enabled)).toBe('failure');
    const advisory = BranchVerdictPolicySchema.parse({
      enabled: true,
      impact: { blockOnUnknown: false },
    });
    expect(branchVerdictConclusion(unknown, advisory)).toBe('neutral');
  });
});

describe('aggregateBranchVerdicts', () => {
  const passed = evaluateBranchVerdict(input());
  const failed = evaluateBranchVerdict(
    input({ tests: { runIds: ['run-1'], total: 2, failed: 1, flaky: 0, unfinished: 0 } }),
  );
  const unknown = evaluateBranchVerdict(input({ gate: null }));

  it('is failed when any enabled project failed, whatever else says', () => {
    expect(aggregateBranchVerdicts([passed, failed, unknown]).verdict).toBe('failed');
  });

  it('is unknown when none failed and one is unknown', () => {
    expect(aggregateBranchVerdicts([passed, unknown]).verdict).toBe('unknown');
  });

  it('is passed only when every enabled project passed', () => {
    expect(aggregateBranchVerdicts([passed, passed]).verdict).toBe('passed');
  });

  it('is not_configured when no project is enabled, and ignores the disabled ones', () => {
    const off = evaluateBranchVerdict(input({ policy: disabled }));
    expect(aggregateBranchVerdicts([off]).verdict).toBe('not_configured');
    expect(aggregateBranchVerdicts([off, passed]).verdict).toBe('passed');
  });

  it('does not pass over a checked-in policy that did not parse', () => {
    const broken = {
      ...evaluateBranchVerdict(input({ policy: disabled, policySource: 'lupin.config.json' })),
      policy: {
        source: 'lupin.config.json' as const,
        enabled: false,
        valid: false,
        hash: 'b'.repeat(64),
      },
    };
    const aggregate = aggregateBranchVerdicts([passed, broken]);
    expect(aggregate.verdict).toBe('not_configured');
    expect(aggregate.reason).toMatch(/could not be read/u);
  });

  it('names the count when more than one checked-in policy did not parse', () => {
    const broken = {
      ...evaluateBranchVerdict(input({ policy: disabled, policySource: 'lupin.config.json' })),
      policy: {
        source: 'lupin.config.json' as const,
        enabled: false,
        valid: false,
        hash: 'b'.repeat(64),
      },
    };
    const aggregate = aggregateBranchVerdicts([broken, { ...broken }, passed]);
    expect(aggregate.verdict).toBe('not_configured');
    expect(aggregate.reason).toMatch(/2 projects have/u);
  });
});

describe('matchGlob', () => {
  it('matches the two documented patterns', () => {
    expect(matchGlob('docs/**', 'docs/guide/a.md')).toBe(true);
    expect(matchGlob('docs/**', 'docs/a.md')).toBe(true);
    expect(matchGlob('docs/**', 'src/a.ts')).toBe(false);
    expect(matchGlob('**/*.md', 'README.md')).toBe(true);
    expect(matchGlob('**/*.md', 'docs/deep/readme.md')).toBe(true);
    expect(matchGlob('**/*.md', 'src/a.ts')).toBe(false);
    expect(matchGlob('src/*.ts', 'src/a.ts')).toBe(true);
    expect(matchGlob('src/*.ts', 'src/deep/a.ts')).toBe(false);
    expect(matchGlob('src/?.ts', 'src/a.ts')).toBe(true);
    expect(matchGlob('src/?.ts', 'src/ab.ts')).toBe(false);
    // Consecutive wildcards revisit a (pattern, path) state, so the memo answers it.
    expect(matchGlob('**/**/*.ts', 'src/deep/a.ts')).toBe(true);
    expect(matchGlob('**/a/**/b.ts', 'src/a/deep/b.ts')).toBe(true);
  });
});

describe('branchVerdictCheck', () => {
  it('names the check after the project and annotates the unmeasured files', () => {
    const evaluated = evaluateBranchVerdict(input({ coverage: { files: [] } }));
    const verdict = {
      ...evaluated,
      github: {
        checkRun: {
          name: 'Lupin: checkout-api',
          conclusion: 'failure' as const,
          detailsUrl: '/dashboard/branches/feature',
        },
        comment: null,
      },
    };
    const check = branchVerdictCheck(verdict, 'checkout-api', '/dashboard/branches/feature');
    expect(check.checkRun.name).toBe('Lupin: checkout-api');
    expect(check.checkRun.conclusion).toBe('failure');
    expect(check.annotations).toHaveLength(1);
    expect(check.annotations[0]?.path).toBe('src/a.ts');
  });

  it('annotates partial and uncovered files, and stays neutral without a decided conclusion', () => {
    const evaluated = evaluateBranchVerdict(
      input({
        changedFiles: [
          { path: 'docs/note.md', status: 'modified', addedLines: [1] },
          { path: 'src/a.ts', status: 'deleted' },
          { path: 'src/covered.ts', status: 'modified', addedLines: [1] },
          { path: 'src/partial.ts', status: 'modified', addedLines: [1, 2, 3] },
          { path: 'src/uncovered.ts', status: 'modified', addedLines: [1] },
        ],
        coverage: {
          files: [
            { path: 'src/covered.ts', executable: [1], covered: [1] },
            { path: 'src/partial.ts', executable: [1, 2, 3], covered: [1] },
            { path: 'src/uncovered.ts', executable: [1, 2], covered: [] },
          ],
        },
      }),
    );
    const check = branchVerdictCheck(evaluated, 'checkout-api', null);
    expect(check.checkRun.conclusion).toBe('neutral');
    expect(check.checkRun.detailsUrl).toBeNull();
    expect(check.annotations.map((annotation) => annotation.annotation_level)).toEqual([
      'warning',
      'notice',
    ]);
    expect(check.annotations.map((annotation) => annotation.title)).toEqual([
      'Partly covered',
      'Not covered',
    ]);
  });
});

describe('isActiveRunState', () => {
  it('treats every queued or running state, in any case, as unfinished', () => {
    for (const status of ['queued', 'PENDING', 'claimed', 'running', 'Starting', 'pending_run']) {
      expect(isActiveRunState(status), status).toBe(true);
    }
    for (const status of ['passed', 'failed', 'cancelled', 'unknown', '']) {
      expect(isActiveRunState(status), status).toBe(false);
    }
  });
});
