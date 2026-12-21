/**
 * The controlled vocabularies, in a module that imports nothing.
 *
 * These constants used to live at the top of `execution.ts`, which meant `dashboard.ts`
 * could not use them: `execution.ts:18` imports `runs`, `runners` and
 * `workspaces` from `dashboard.ts`, so a reciprocal import would be a cycle. That is
 * why `runs.gateStatus` ended up with a hand-written three-value list that had drifted
 * from the contract — `passed`/`failed`/`skipped`, where the contract is
 * `passed`/`failed`/`warning`/`unknown`/`not_evaluated` (ledger P-5). The two lists
 * could not be compared by the compiler, so nothing noticed that `skipped` is not a
 * contract value and that three of the five contract values were rejected outright.
 *
 * A leaf module fixes it structurally rather than by a second hand-written list.
 * `execution.ts` re-exports every name from here, so nothing downstream of
 * `@lupin/db` changes, and `dashboard.ts` can now import the same constant the
 * contract is generated from. One vocabulary, one place to widen it, and the compiler
 * compares the two columns instead of a reader doing it.
 *
 * **The contract is the authority.** These mirror `GateStatusSchema` and friends in
 * `@lupin/shared-contracts`, which is what the API and the client both validate
 * against. A value here that the contract does not define is a value the product
 * cannot represent, and a value the contract defines that is missing here is a value
 * the database rejects — which is exactly the state this module exists to end.
 */

export const EXECUTION_JOB_STATES = [
  'queued',
  'leased',
  'completed',
  'failed',
  'cancelled',
  'requeued',
] as const;
export type ExecutionJobState = (typeof EXECUTION_JOB_STATES)[number];

export const ARTIFACT_KINDS = [
  'report',
  'junit',
  'json',
  'log',
  'stdout',
  'stderr',
  'screenshot',
  'video',
  'trace',
  'html',
  'attachment',
  'other',
] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const GATE_STATUSES = ['passed', 'failed', 'warning', 'unknown', 'not_evaluated'] as const;
export type GateStatus = (typeof GATE_STATUSES)[number];

export const RELEASE_DECISIONS = ['ready', 'ready_with_warnings', 'blocked', 'unknown'] as const;
export type ReleaseDecision = (typeof RELEASE_DECISIONS)[number];

export const QUALITY_DOMAINS = [
  'browser',
  'api',
  'mobile',
  'performance',
  'security',
  'accessibility',
  'other',
] as const;
export type QualityDomain = (typeof QUALITY_DOMAINS)[number];

export const DOMAIN_STATUSES = [
  'passed',
  'failed',
  'warning',
  'unknown',
  'not_configured',
  'not_implemented',
] as const;
export type DomainStatus = (typeof DOMAIN_STATUSES)[number];

export type QualityPolicyRule = {
  domain: QualityDomain;
  required: boolean;
  minimumPassRate?: number;
  maxSeverity?: 'critical' | 'high' | 'medium' | 'low';
  requiredArtifactKinds: ArtifactKind[];
};

// ─── Quality Desk (manual QA) ───────────────────────────────────────────────
//
// The Quality Desk domain ships as one additive migration (`0070_quality_desk`).
// These vocabularies are the database's copy of the manual-QA values. When the API
// lands, `@lupin/shared-contracts` must mirror them and a test must compare the two
// (the `GATE_STATUSES` precedent) — the database is not a second, unread authority.

export const TEST_CASE_PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
export type TestCasePriority = (typeof TEST_CASE_PRIORITIES)[number];

export const TEST_CASE_TYPES = [
  'functional',
  'smoke',
  'regression',
  'performance',
  'security',
  'accessibility',
  'usability',
  'other',
] as const;
export type TestCaseType = (typeof TEST_CASE_TYPES)[number];

export const TEST_CASE_STATUSES = ['draft', 'active', 'deprecated', 'archived'] as const;
export type TestCaseStatus = (typeof TEST_CASE_STATUSES)[number];

export const TEST_PLAN_STATUSES = ['draft', 'active', 'completed', 'archived'] as const;
export type TestPlanStatus = (typeof TEST_PLAN_STATUSES)[number];

export const MANUAL_RUN_STATUSES = ['in_progress', 'completed', 'abandoned'] as const;
export type ManualRunStatus = (typeof MANUAL_RUN_STATUSES)[number];

export const MANUAL_RESULT_STATUSES = [
  'not_run',
  'passed',
  'failed',
  'blocked',
  'skipped',
] as const;
export type ManualResultStatus = (typeof MANUAL_RESULT_STATUSES)[number];

export const EXPLORATORY_STATUSES = ['active', 'completed', 'abandoned'] as const;
export type ExploratoryStatus = (typeof EXPLORATORY_STATUSES)[number];

export const CASE_APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type CaseApprovalStatus = (typeof CASE_APPROVAL_STATUSES)[number];
