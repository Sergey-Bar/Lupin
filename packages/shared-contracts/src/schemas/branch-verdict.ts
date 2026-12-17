import { z } from 'zod/v4';

/**
 * The branch verdict: one answer to "can this branch merge?".
 *
 * It joins three pieces of evidence that already existed separately — the pull-request gate,
 * the impact of the change on tests, and the flakiness of the head run — under one policy
 * read from `lupin.config.json`. The schema is the wire contract for the CLI, the API and the
 * branch page, and it is deliberately strict about the two claims that must never be made:
 *
 * - a **pass** needs a passing gate, no failing test, and no required file whose coverage was
 *   never measured;
 * - an **unknown** or **not configured** answer always carries the sentence that says what is
 *   missing.
 *
 * Flakiness has one authority: `QualityPolicy.maxFlakyRate` in the execution store. There is
 * no flakiness field here, and adding one would be the second authority this schema exists to
 * avoid.
 */

export const BRANCH_VERDICT_VERSION = 'branch-verdict/1' as const;

export const BRANCH_VERDICT_VERDICTS = ['passed', 'failed', 'unknown', 'not_configured'] as const;
export type BranchVerdictValue = (typeof BRANCH_VERDICT_VERDICTS)[number];
export const BranchVerdictValueSchema = z.enum(BRANCH_VERDICT_VERDICTS);

export const BRANCH_VERDICT_POLICY_SOURCES = ['lupin.config.json', 'installation-default'] as const;
export type BranchVerdictPolicySource = (typeof BRANCH_VERDICT_POLICY_SOURCES)[number];
export const BranchVerdictPolicySourceSchema = z.enum(BRANCH_VERDICT_POLICY_SOURCES);

export const IMPACT_MODES = ['enforce', 'advisory'] as const;
export type ImpactMode = (typeof IMPACT_MODES)[number];

export const CHANGED_FILE_STATUSES = ['added', 'modified', 'deleted', 'renamed'] as const;
export type ChangedFileStatus = (typeof CHANGED_FILE_STATUSES)[number];

export const IMPACT_FILE_STATES = [
  'covered',
  'partial',
  'uncovered',
  'unknown',
  'not_applicable',
] as const;
export type ImpactFileState = (typeof IMPACT_FILE_STATES)[number];

export const IMPACT_TEST_SOURCES = ['coverage', 'named', 'history'] as const;
export type ImpactTestSource = (typeof IMPACT_TEST_SOURCES)[number];

/** The longest a caller may wait for a head run before the CLI posts a timeout. */
export const DEFAULT_WAIT_TIMEOUT_MS = 900_000;
export const MIN_WAIT_TIMEOUT_MS = 1_000;
export const MAX_WAIT_TIMEOUT_MS = 3_600_000;

/**
 * `lupin.config.json` → `health.branchVerdict`.
 *
 * `enabled` is off by default: a check that reddens every pull request on the day it lands is
 * switched off before it has judged anything. `impact.mode: "advisory"` reports the impact
 * without letting an unmeasured file decide the verdict; `blockOnUnknown: false` keeps the
 * verdict `unknown` but lets the check be neutral rather than a failure.
 */
export const BranchVerdictImpactPolicySchema = z
  .object({
    mode: z.enum(IMPACT_MODES).default('enforce'),
    /** Repository-relative globs whose changed files never need coverage. */
    ignore: z.array(z.string().trim().min(1).max(1_024)).max(500).default([]),
    blockOnUnknown: z.boolean().default(true),
  })
  .strict();
export type BranchVerdictImpactPolicy = z.infer<typeof BranchVerdictImpactPolicySchema>;

export const BranchVerdictPolicySchema = z
  .object({
    enabled: z.boolean().default(false),
    // `prefault` parses the empty object, so the nested defaults apply; `default` would return
    // it untouched and leave `impact: {}` as the parsed policy.
    impact: BranchVerdictImpactPolicySchema.prefault({}),
    waitTimeoutMs: z
      .number()
      .int()
      .min(MIN_WAIT_TIMEOUT_MS)
      .max(MAX_WAIT_TIMEOUT_MS)
      .default(DEFAULT_WAIT_TIMEOUT_MS),
  })
  .strict();
export type BranchVerdictPolicy = z.infer<typeof BranchVerdictPolicySchema>;

/** The policy a project with no `health.branchVerdict` block runs under: off. */
export const DEFAULT_BRANCH_VERDICT_POLICY: BranchVerdictPolicy = BranchVerdictPolicySchema.parse(
  {},
);

/** One changed file, as the CLI read it from the diff. */
export const BranchVerdictChangedFileSchema = z
  .object({
    path: z.string().min(1).max(1_024),
    status: z.enum(CHANGED_FILE_STATUSES),
    /** The line numbers the change added, in the new file. Omitted: no executable change. */
    addedLines: z.array(z.number().int().min(1)).max(50_000).optional(),
  })
  .strict();
export type BranchVerdictChangedFile = z.infer<typeof BranchVerdictChangedFileSchema>;

/** `POST /api/v1/projects/:id/branch-verdict`. */
export const BranchVerdictRequestSchema = z
  .object({
    branch: z.string().trim().min(1).max(255),
    commit: z.string().regex(/^[0-9a-f]{7,64}$/iu),
    base: z.string().trim().min(1).max(255).optional(),
    pullRequest: z.number().int().min(1).optional(),
    changedFiles: z.array(BranchVerdictChangedFileSchema).max(5_000),
  })
  .strict();
export type BranchVerdictRequest = z.infer<typeof BranchVerdictRequestSchema>;

/** One test the impact selection names, and how it was selected. */
export const ImpactTestSchema = z
  .object({
    id: z.string().min(1).max(1_024),
    path: z.string().min(1).max(1_024),
    source: z.enum(IMPACT_TEST_SOURCES),
  })
  .strict();
export type ImpactTest = z.infer<typeof ImpactTestSchema>;

/**
 * One changed file's impact.
 *
 * `state` is required on purpose: a file the engine could not place must say `unknown`, not
 * be omitted or left to a default that reads as measured. `reason` is the sentence a reader
 * sees beside the state.
 */
export const ImpactFileSchema = z
  .object({
    path: z.string().min(1).max(1_024),
    status: z.enum(CHANGED_FILE_STATUSES),
    state: z.enum(IMPACT_FILE_STATES),
    changedExecutableLines: z.number().int().min(0),
    coveredLines: z.number().int().min(0),
    tests: z.array(ImpactTestSchema).max(500),
    reason: z.string().min(1).max(2_000),
  })
  .strict();
export type ImpactFile = z.infer<typeof ImpactFileSchema>;

export const BranchVerdictGateSchema = z
  .object({
    /** `null` when the gate was not evaluated at all. */
    verdict: z.enum(['passed', 'failed']).nullable(),
    reasons: z.array(z.string().min(1).max(2_000)).max(100),
  })
  .strict();
export type BranchVerdictGate = z.infer<typeof BranchVerdictGateSchema>;

export const BranchVerdictTestsSchema = z
  .object({
    runIds: z.array(z.string().min(1)).max(50),
    total: z.number().int().min(0),
    failed: z.number().int().min(0),
    flaky: z.number().int().min(0),
    /** Percent, 0–100. */
    flakyRate: z.number().min(0).max(100),
    unfinished: z.number().int().min(0),
  })
  .strict();
export type BranchVerdictTests = z.infer<typeof BranchVerdictTestsSchema>;

export const BranchVerdictImpactSchema = z
  .object({
    /** Whether an unmeasured file can stop a pass: `false` only under `impact.mode: advisory`. */
    required: z.boolean(),
    files: z.array(ImpactFileSchema).max(5_000),
    uncovered: z.number().int().min(0),
    unknown: z.number().int().min(0),
    ignored: z.number().int().min(0),
  })
  .strict();
export type BranchVerdictImpact = z.infer<typeof BranchVerdictImpactSchema>;

export const BranchVerdictPolicyRecordSchema = z
  .object({
    source: BranchVerdictPolicySourceSchema,
    enabled: z.boolean(),
    /** False when the block exists but did not parse; enabled is then the default, not a choice. */
    valid: z.boolean(),
    /** sha256 of the normalised policy, so a changed policy is a different verdict. */
    hash: z.string().regex(/^[0-9a-f]{64}$/u),
  })
  .strict();
export type BranchVerdictPolicyRecord = z.infer<typeof BranchVerdictPolicyRecordSchema>;

export const BranchVerdictEvidenceSchema = z
  .object({
    pagePath: z.string().min(1).max(2_000),
    runIds: z.array(z.string().min(1)).max(50),
  })
  .strict();
export type BranchVerdictEvidence = z.infer<typeof BranchVerdictEvidenceSchema>;

export const BRANCH_VERDICT_CONCLUSIONS = [
  'success',
  'failure',
  'neutral',
  'skipped',
  'timed_out',
  'cancelled',
] as const;
export type BranchVerdictConclusion = (typeof BRANCH_VERDICT_CONCLUSIONS)[number];

export const BranchVerdictCheckRunSchema = z
  .object({
    name: z.string().min(1).max(200),
    conclusion: z.enum(BRANCH_VERDICT_CONCLUSIONS),
    detailsUrl: z.string().max(2_000).nullable(),
  })
  .strict();
export type BranchVerdictCheckRun = z.infer<typeof BranchVerdictCheckRunSchema>;

export const BranchVerdictGitHubSchema = z
  .object({
    checkRun: BranchVerdictCheckRunSchema.nullable(),
    comment: z.string().max(65_000).nullable(),
  })
  .strict();
export type BranchVerdictGitHub = z.infer<typeof BranchVerdictGitHubSchema>;

/**
 * The rendered payload a CI job posts with its own GitHub token: one check per project and
 * one aggregate comment. Rendered by the server, posted by the job, so `GITHUB_TOKEN` never
 * reaches Lupin and `LUPIN_TOKEN` never reaches GitHub.
 */
export const BranchVerdictGitHubPayloadSchema = z
  .object({
    sha: z.string().regex(/^[0-9a-f]{7,64}$/iu),
    checks: z
      .array(
        z
          .object({
            name: z.string().min(1).max(200),
            status: z.literal('completed'),
            conclusion: z.enum(BRANCH_VERDICT_CONCLUSIONS),
            details_url: z.string().max(2_000).optional(),
            output: z
              .object({
                title: z.string().min(1).max(255),
                summary: z.string().max(65_000),
                annotations: z.array(z.unknown()).max(50),
              })
              .strict(),
          })
          .strict(),
      )
      .max(500),
    comment: z
      .object({ marker: z.string().min(1).max(200), body: z.string().max(65_000) })
      .strict()
      .nullable(),
  })
  .strict();
export type BranchVerdictGitHubPayload = z.infer<typeof BranchVerdictGitHubPayloadSchema>;

/** The shape the two fail-closed rules read, before the schema's own refinements. */
interface BranchVerdictShape {
  pending: boolean;
  verdict: BranchVerdictValue;
  gate: { verdict: 'passed' | 'failed' | null };
  tests: { failed: number };
  impact: { required: boolean; files: readonly { state: string }[] };
  reasons: readonly unknown[];
}

interface VerdictProblem {
  path: (string | number)[];
  message: string;
}

function pendingProblems(verdict: BranchVerdictShape): VerdictProblem[] {
  // One rule, not two. The branch this replaced tried to report "a pass is not pending"
  // after the guard above had already returned whenever `pending` was true and the verdict
  // was not `unknown` — so it was unreachable, and a mutation run on 2026-12-16 left every
  // mutant in it Survived because no input could reach it.
  return verdict.pending && verdict.verdict !== 'unknown'
    ? [{ path: ['pending'], message: 'a pending verdict is always unknown' }]
    : [];
}

function passProblems(verdict: BranchVerdictShape): VerdictProblem[] {
  if (verdict.verdict !== 'passed') return [];
  const problems: VerdictProblem[] = [];
  if (verdict.gate.verdict !== 'passed') {
    problems.push({ path: ['gate', 'verdict'], message: 'a pass needs a passing gate' });
  }
  if (verdict.tests.failed > 0) {
    problems.push({ path: ['tests', 'failed'], message: 'a pass has no failing test' });
  }
  const unmeasured =
    verdict.impact.required && verdict.impact.files.some((file) => file.state === 'unknown');
  if (unmeasured) {
    problems.push({
      path: ['impact', 'files'],
      message: 'a pass has no required file with unknown coverage',
    });
  }
  return problems;
}

function reasonProblems(verdict: BranchVerdictShape): VerdictProblem[] {
  const needsReason = verdict.verdict === 'unknown' || verdict.verdict === 'not_configured';
  return needsReason && verdict.reasons.length === 0
    ? [{ path: ['reasons'], message: `${verdict.verdict} always says what is missing` }]
    : [];
}

function branchVerdictProblems(verdict: BranchVerdictShape): VerdictProblem[] {
  return [...pendingProblems(verdict), ...passProblems(verdict), ...reasonProblems(verdict)];
}

/**
 * One project's answer, and the evidence behind it.
 *
 * The two fail-closed rules are enforced here rather than left to the engine: a client that
 * builds a `BranchVerdict` by hand still cannot say `passed` over an unmeasured required file
 * or over a failing test, and an `unknown`/`not_configured` answer always explains itself.
 */
export const BranchVerdictSchema = z
  .object({
    version: z.literal(BRANCH_VERDICT_VERSION),
    projectId: z.string().min(1),
    branch: z.string().min(1).max(255),
    commit: z.string().min(7).max(64),
    base: z.string().max(255).nullable(),
    verdict: BranchVerdictValueSchema,
    pending: z.boolean(),
    policy: BranchVerdictPolicyRecordSchema,
    gate: BranchVerdictGateSchema,
    tests: BranchVerdictTestsSchema,
    impact: BranchVerdictImpactSchema,
    reasons: z.array(z.string().min(1).max(2_000)).max(100),
    evidence: BranchVerdictEvidenceSchema,
    github: BranchVerdictGitHubSchema,
    /** What the job posts, when the server rendered it. */
    githubPayload: BranchVerdictGitHubPayloadSchema.optional(),
  })
  .strict()
  .superRefine((verdict, ctx) => {
    for (const problem of branchVerdictProblems(verdict)) {
      ctx.addIssue({ code: 'custom', path: problem.path, message: problem.message });
    }
  });
export type BranchVerdict = z.infer<typeof BranchVerdictSchema>;

/** `GET /api/v1/branch-verdict`: each enabled project's answer for one head. */
export const BranchVerdictPortfolioSchema = z
  .object({
    branch: z.string().min(1).max(255),
    commit: z.string().min(7).max(64),
    /** The aggregate: passed only when every enabled project passed. */
    verdict: BranchVerdictValueSchema,
    reason: z.string().min(1).max(2_000),
    projects: z.array(BranchVerdictSchema).max(500),
    /** The rendered checks and aggregate comment for `lupin verdict --post`. */
    githubPayload: BranchVerdictGitHubPayloadSchema.optional(),
  })
  .strict();
export type BranchVerdictPortfolio = z.infer<typeof BranchVerdictPortfolioSchema>;
