import { describe, expect, it } from 'vitest';
import {
  BranchVerdictPolicySchema,
  BranchVerdictPortfolioSchema,
  BranchVerdictRequestSchema,
  BranchVerdictSchema,
  DEFAULT_BRANCH_VERDICT_POLICY,
  HealthPolicySchema,
  ImpactFileSchema,
  type BranchVerdict,
} from './index.js';

const SHA = 'a'.repeat(40);

function verdict(overrides: Partial<BranchVerdict> = {}): BranchVerdict {
  return {
    version: 'branch-verdict/1',
    projectId: 'project-1',
    branch: 'main',
    commit: SHA,
    base: null,
    verdict: 'passed',
    pending: false,
    policy: { source: 'lupin.config.json', enabled: true, valid: true, hash: 'c'.repeat(64) },
    gate: { verdict: 'passed', reasons: [] },
    tests: { runIds: ['run-1'], total: 3, failed: 0, flaky: 0, flakyRate: 0, unfinished: 0 },
    impact: {
      required: true,
      files: [
        {
          path: 'src/a.ts',
          status: 'modified',
          state: 'covered',
          changedExecutableLines: 2,
          coveredLines: 2,
          tests: [],
          reason: 'All 2 changed executable lines ran.',
        },
      ],
      uncovered: 0,
      unknown: 0,
      ignored: 0,
    },
    reasons: [],
    evidence: { pagePath: `/dashboard/branches/main?commit=${SHA}`, runIds: ['run-1'] },
    github: { checkRun: null, comment: null },
    ...overrides,
  };
}

describe('BranchVerdictPolicySchema', () => {
  it('is off by default, and defaults every nested toggle', () => {
    expect(DEFAULT_BRANCH_VERDICT_POLICY).toEqual({
      enabled: false,
      impact: { mode: 'enforce', ignore: [], blockOnUnknown: true },
      waitTimeoutMs: 900_000,
    });
  });

  it('accepts the documented block and applies its defaults', () => {
    expect(BranchVerdictPolicySchema.parse({ enabled: true })).toEqual({
      enabled: true,
      impact: { mode: 'enforce', ignore: [], blockOnUnknown: true },
      waitTimeoutMs: 900_000,
    });
    expect(
      BranchVerdictPolicySchema.parse({
        enabled: true,
        impact: { mode: 'advisory', ignore: ['docs/**'], blockOnUnknown: false },
        waitTimeoutMs: 60_000,
      }).impact.mode,
    ).toBe('advisory');
  });

  it('refuses an unknown key, a bad mode and an out-of-range wait', () => {
    expect(BranchVerdictPolicySchema.safeParse({ enabled: true, extra: 1 }).success).toBe(false);
    expect(BranchVerdictPolicySchema.safeParse({ impact: { mode: 'ignore' } }).success).toBe(false);
    expect(BranchVerdictPolicySchema.safeParse({ waitTimeoutMs: 0 }).success).toBe(false);
    expect(BranchVerdictPolicySchema.safeParse({ waitTimeoutMs: 4_000_000 }).success).toBe(false);
  });

  it('is the health policy key, beside the existing blocks', () => {
    const parsed = HealthPolicySchema.parse({
      gate: { minDiffCoverage: 80 },
      branchVerdict: { enabled: true },
    });
    expect(parsed.branchVerdict?.enabled).toBe(true);
    expect(parsed.gate?.minDiffCoverage).toBe(80);
  });
});

describe('BranchVerdictRequestSchema', () => {
  const request = {
    branch: 'main',
    commit: SHA,
    changedFiles: [{ path: 'src/a.ts', status: 'modified', addedLines: [4, 5] }],
  };

  it('parses a request, with and without a base and pull request', () => {
    expect(BranchVerdictRequestSchema.parse(request).changedFiles).toHaveLength(1);
    expect(
      BranchVerdictRequestSchema.parse({ ...request, base: 'main', pullRequest: 7 }).base,
    ).toBe('main');
  });

  it('refuses a non-sha commit, an unknown status and an absolute-looking path', () => {
    expect(BranchVerdictRequestSchema.safeParse({ ...request, commit: 'nope' }).success).toBe(
      false,
    );
    expect(
      BranchVerdictRequestSchema.safeParse({
        ...request,
        changedFiles: [{ path: 'src/a.ts', status: 'edited' }],
      }).success,
    ).toBe(false);
    // Path validation against the repository root is the API's; the schema caps length only.
    expect(
      BranchVerdictRequestSchema.safeParse({
        ...request,
        changedFiles: [{ path: 'a'.repeat(1_025), status: 'added' }],
      }).success,
    ).toBe(false);
  });

  it('caps the file count and each file’s added lines', () => {
    expect(
      BranchVerdictRequestSchema.safeParse({
        ...request,
        changedFiles: Array.from({ length: 5_001 }, (_, index) => ({
          path: `src/${String(index)}.ts`,
          status: 'modified',
        })),
      }).success,
    ).toBe(false);
    expect(
      BranchVerdictRequestSchema.safeParse({
        ...request,
        changedFiles: [
          {
            path: 'src/a.ts',
            status: 'modified',
            addedLines: Array.from({ length: 50_001 }, (_, index) => index + 1),
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('ImpactFileSchema', () => {
  it('requires a state and a reason', () => {
    expect(ImpactFileSchema.safeParse({ path: 'src/a.ts', status: 'modified' }).success).toBe(
      false,
    );
    expect(
      ImpactFileSchema.safeParse({
        path: 'src/a.ts',
        status: 'modified',
        state: 'unknown',
        changedExecutableLines: 0,
        coveredLines: 0,
        tests: [],
        reason: '',
      }).success,
    ).toBe(false);
  });
});

describe('BranchVerdictSchema', () => {
  it('parses a passing verdict', () => {
    expect(BranchVerdictSchema.parse(verdict()).verdict).toBe('passed');
  });

  it('refuses a pass with an unknown required file', () => {
    const uncertain = verdict({
      impact: {
        required: true,
        files: [
          {
            path: 'src/a.ts',
            status: 'modified',
            state: 'unknown',
            changedExecutableLines: 0,
            coveredLines: 0,
            tests: [],
            reason: 'No coverage was measured for this file.',
          },
        ],
        uncovered: 0,
        unknown: 1,
        ignored: 0,
      },
    });
    expect(BranchVerdictSchema.safeParse(uncertain).success).toBe(false);
  });

  it('allows an advisory pass to carry an unknown file, because impact is not required', () => {
    const advisory = verdict({
      impact: {
        required: false,
        files: [
          {
            path: 'src/a.ts',
            status: 'modified',
            state: 'unknown',
            changedExecutableLines: 0,
            coveredLines: 0,
            tests: [],
            reason: 'No coverage was measured for this file.',
          },
        ],
        uncovered: 0,
        unknown: 1,
        ignored: 0,
      },
    });
    expect(BranchVerdictSchema.parse(advisory).impact.required).toBe(false);
  });

  it('refuses a pass with a failed test', () => {
    expect(
      BranchVerdictSchema.safeParse(
        verdict({
          tests: { runIds: [], total: 1, failed: 1, flaky: 0, flakyRate: 0, unfinished: 0 },
        }),
      ).success,
    ).toBe(false);
  });

  it('refuses a pass whose gate did not pass', () => {
    expect(
      BranchVerdictSchema.safeParse(verdict({ gate: { verdict: 'failed', reasons: ['x'] } }))
        .success,
    ).toBe(false);
    expect(
      BranchVerdictSchema.safeParse(verdict({ gate: { verdict: null, reasons: [] } })).success,
    ).toBe(false);
  });

  it('refuses a pending pass', () => {
    expect(BranchVerdictSchema.safeParse(verdict({ pending: true })).success).toBe(false);
  });

  it('refuses an unknown or not_configured verdict with no reason', () => {
    const unknown = verdict({ verdict: 'unknown', reasons: [] });
    expect(BranchVerdictSchema.safeParse(unknown).success).toBe(false);
    const notConfigured = verdict({
      verdict: 'not_configured',
      policy: { source: 'installation-default', enabled: false, valid: true, hash: 'd'.repeat(64) },
      reasons: [],
    });
    expect(BranchVerdictSchema.safeParse(notConfigured).success).toBe(false);
    expect(
      BranchVerdictSchema.safeParse({ ...notConfigured, reasons: ['Add the policy block.'] })
        .success,
    ).toBe(true);
  });

  it('refuses an unknown verdict with an empty reason string', () => {
    expect(
      BranchVerdictSchema.safeParse(verdict({ verdict: 'unknown', reasons: [''] })).success,
    ).toBe(false);
  });
});

describe('BranchVerdictPortfolioSchema', () => {
  it('parses an aggregate with one project', () => {
    const parsed = BranchVerdictPortfolioSchema.parse({
      branch: 'main',
      commit: SHA,
      verdict: 'passed',
      reason: 'Every enabled project passed.',
      projects: [verdict()],
    });
    expect(parsed.projects).toHaveLength(1);
  });
});
