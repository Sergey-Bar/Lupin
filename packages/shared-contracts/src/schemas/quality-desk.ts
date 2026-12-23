import { z } from 'zod/v4';

/**
 * The Quality Desk request contracts (QA OS W4).
 *
 * The database enforces the same vocabularies with checks; these schemas are the door, so a
 * bad priority reaches a 400 naming the field instead of a SQL error. The bodies are
 * deliberately separate from the stored row: a caller does not send `id`, `workspace_id`,
 * `version`, `created_at` or `deleted_at`.
 */
const Id = z.string().uuid();
const OptionText = z.string().min(1).max(200).nullable().optional();

export const TEST_CASE_PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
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
export const TEST_CASE_STATUSES = ['draft', 'active', 'deprecated', 'archived'] as const;
export const CASE_APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;

const CustomFieldsSchema = z.record(z.string().min(1).max(100), z.unknown());
export type CustomFields = z.infer<typeof CustomFieldsSchema>;

export const TestStepBodySchema = z.object({
  action: z.string().min(1).max(2000),
  expected: z.string().min(1).max(2000).optional(),
});

const TestCaseFields = {
  suiteId: Id.nullable(),
  title: z.string().min(1).max(300),
  steps: z.array(TestStepBodySchema).max(500),
  expected: z.string().min(1).max(200).nullable(),
  priority: z.enum(TEST_CASE_PRIORITIES),
  type: z.enum(TEST_CASE_TYPES),
  status: z.enum(TEST_CASE_STATUSES),
  owner: z.string().min(1).max(200).nullable(),
  tags: z.array(z.string().min(1).max(60)).max(50),
  customFields: CustomFieldsSchema,
  workflowState: z.string().min(1).max(100).nullable(),
};

export const TestCaseBodySchema = z.object({
  suiteId: TestCaseFields.suiteId.optional(),
  title: TestCaseFields.title,
  steps: TestCaseFields.steps.default([]),
  expected: TestCaseFields.expected.optional(),
  priority: TestCaseFields.priority.default('medium'),
  type: TestCaseFields.type.default('functional'),
  status: TestCaseFields.status.default('draft'),
  owner: TestCaseFields.owner.optional(),
  tags: TestCaseFields.tags.default([]),
  customFields: TestCaseFields.customFields.default({}),
  workflowState: TestCaseFields.workflowState.optional(),
});
export type TestCaseBody = z.infer<typeof TestCaseBodySchema>;

/**
 * A patch changes only the fields it names: the fields above carry no defaults here, so
 * `PATCH { priority }` does not clear `steps` or reset `status` to `draft`.
 */
export const TestCasePatchSchema = z.object(TestCaseFields).partial();
export type TestCasePatch = z.infer<typeof TestCasePatchSchema>;

export const RequirementBodySchema = z.object({
  source: z.string().min(1).max(64),
  externalId: z.string().min(1).max(200),
  title: z.string().min(1).max(300),
  link: z.string().max(2000).nullable().optional(),
});
export type RequirementBody = z.infer<typeof RequirementBodySchema>;

export const TEST_PLAN_STATUSES = ['draft', 'active', 'completed', 'archived'] as const;
export const PlanBodySchema = z.object({
  name: z.string().min(1).max(300),
  release: OptionText,
  scope: z.string().max(2000).nullable().optional(),
  startsOn: z.iso.date().nullable().optional(),
  endsOn: z.iso.date().nullable().optional(),
  owner: OptionText,
  status: z.enum(TEST_PLAN_STATUSES).default('draft'),
});
export type PlanBody = z.infer<typeof PlanBodySchema>;

export const MANUAL_RUN_STATUSES = ['in_progress', 'completed', 'abandoned'] as const;
export const ManualRunBodySchema = z.object({
  planId: Id.nullable().optional(),
  name: OptionText,
});
export type ManualRunBody = z.infer<typeof ManualRunBodySchema>;

export const MANUAL_RESULT_STATUSES = [
  'not_run',
  'passed',
  'failed',
  'blocked',
  'skipped',
] as const;
export const ManualResultBodySchema = z.object({
  caseId: Id,
  status: z.enum(MANUAL_RESULT_STATUSES).default('not_run'),
  notes: z.string().max(4000).nullable().optional(),
  /** Artifact ids from the existing artifact store; this is not a second evidence store. */
  attachments: z.array(Id).max(50).default([]),
  executedBy: OptionText,
});
export type ManualResultBody = z.infer<typeof ManualResultBodySchema>;

export const EXPLORATORY_STATUSES = ['active', 'completed', 'abandoned'] as const;
export const ExploratoryBodySchema = z.object({
  charter: z.string().min(1).max(2000),
  durationMinutes: z.number().int().nonnegative().nullable().optional(),
  notes: z.string().max(8000).nullable().optional(),
  findings: z.array(z.record(z.string(), z.unknown())).max(200).default([]),
  status: z.enum(EXPLORATORY_STATUSES).default('active'),
});
export type ExploratoryBody = z.infer<typeof ExploratoryBodySchema>;

export const AutomationLinkBodySchema = z.object({ testStableId: z.string().min(1).max(500) });
export const RequirementLinkBodySchema = z.object({ caseId: Id });
export const PlanCaseBodySchema = z.object({ caseId: Id });
export const ManualRunStatusBodySchema = z.object({ status: z.enum(MANUAL_RUN_STATUSES) });

/**
 * The read shapes the Quality Desk returns. They name only the fields a screen reads; the
 * database row may carry more, and a response is not a place to leak what nobody uses.
 */
export const TestCaseViewSchema = z.object({
  id: Id,
  suiteId: Id.nullable(),
  title: z.string().min(1),
  steps: z.array(TestStepBodySchema),
  expected: z.string().nullable(),
  priority: z.enum(TEST_CASE_PRIORITIES),
  type: z.enum(TEST_CASE_TYPES),
  status: z.enum(TEST_CASE_STATUSES),
  owner: z.string().nullable(),
  tags: z.array(z.string()),
  customFields: CustomFieldsSchema,
  workflowState: z.string().nullable(),
  version: z.number().int().min(1),
  deletedAt: z.string().nullable(),
});
export type TestCaseView = z.infer<typeof TestCaseViewSchema>;
export const CasesResponseSchema = z.object({ cases: z.array(TestCaseViewSchema) });
export type CasesResponse = z.infer<typeof CasesResponseSchema>;

export const PlanViewSchema = z.object({
  id: Id,
  name: z.string().min(1),
  release: z.string().nullable(),
  status: z.enum(TEST_PLAN_STATUSES),
});
export type PlanView = z.infer<typeof PlanViewSchema>;
export const PlansResponseSchema = z.object({ plans: z.array(PlanViewSchema) });
export type PlansResponse = z.infer<typeof PlansResponseSchema>;

export const RequirementViewSchema = z.object({
  id: Id,
  source: z.string().min(1),
  externalId: z.string().min(1),
  title: z.string().min(1),
  link: z.string().nullable(),
});
export type RequirementView = z.infer<typeof RequirementViewSchema>;
export const RequirementsResponseSchema = z.object({
  requirements: z.array(RequirementViewSchema),
});
export type RequirementsResponse = z.infer<typeof RequirementsResponseSchema>;

export const ExploratoryViewSchema = z.object({
  id: Id,
  charter: z.string().min(1),
  durationMinutes: z.number().int().nullable(),
  status: z.enum(EXPLORATORY_STATUSES),
});
export type ExploratoryView = z.infer<typeof ExploratoryViewSchema>;
export const ExploratoryResponseSchema = z.object({ sessions: z.array(ExploratoryViewSchema) });
export type ExploratoryResponse = z.infer<typeof ExploratoryResponseSchema>;

export const TraceabilityCaseSchema = z.object({
  id: Id,
  title: z.string().min(1),
  status: z.enum(TEST_CASE_STATUSES),
  deleted: z.boolean(),
  latestResult: z.enum(MANUAL_RESULT_STATUSES).nullable(),
  automatedTests: z.array(z.string()),
});
export const TraceabilitySchema = z.object({
  requirements: z.array(RequirementViewSchema.extend({ cases: z.array(TraceabilityCaseSchema) })),
  gaps: z.object({
    requirementsWithoutCases: z.array(Id),
    casesWithoutRequirement: z.array(Id),
    casesWithoutResult: z.array(Id),
  }),
});
export type Traceability = z.infer<typeof TraceabilitySchema>;

export const CaseFieldChangeSchema = z.object({
  field: z.string().min(1),
  before: z.unknown(),
  after: z.unknown(),
});

export const CaseHistoryViewSchema = z.object({
  version: z.number().int().min(1),
  changedBy: z.string().nullable(),
  changedAt: z.string(),
  diff: z.array(CaseFieldChangeSchema),
});
export const AutomationLinkViewSchema = z.object({ testStableId: z.string().min(1) });
export const CaseDetailSchema = z.object({
  case: TestCaseViewSchema,
  history: z.array(CaseHistoryViewSchema),
  automationLinks: z.array(AutomationLinkViewSchema),
});
export type CaseDetail = z.infer<typeof CaseDetailSchema>;

export const PlanDetailSchema = z.object({
  plan: PlanViewSchema,
  cases: z.array(TestCaseViewSchema),
});
export type PlanDetail = z.infer<typeof PlanDetailSchema>;

export const ManualRunViewSchema = z.object({
  id: Id,
  planId: Id.nullable(),
  name: z.string().nullable(),
  status: z.enum(MANUAL_RUN_STATUSES),
});
export type ManualRunView = z.infer<typeof ManualRunViewSchema>;

export const ManualResultViewSchema = z.object({
  id: Id,
  runId: Id,
  caseId: Id,
  status: z.enum(MANUAL_RESULT_STATUSES),
  notes: z.string().nullable(),
  executedAt: z.string().nullable(),
});
export type ManualResultView = z.infer<typeof ManualResultViewSchema>;

export const WorkflowStateBodySchema = z.object({
  name: z.string().min(1).max(100),
  label: z.string().min(1).max(200),
  position: z.number().int().nonnegative().default(0),
  terminal: z.boolean().default(false),
});
export type WorkflowStateBody = z.infer<typeof WorkflowStateBodySchema>;

export const WorkflowStateViewSchema = z.object({
  id: Id,
  name: z.string().min(1),
  label: z.string().min(1),
  position: z.number().int().nonnegative(),
  terminal: z.boolean(),
});
export type WorkflowStateView = z.infer<typeof WorkflowStateViewSchema>;
export const WorkflowStatesResponseSchema = z.object({
  states: z.array(WorkflowStateViewSchema),
});
export type WorkflowStatesResponse = z.infer<typeof WorkflowStatesResponseSchema>;

export const CaseCommentBodySchema = z.object({
  body: z.string().min(1).max(8000),
});
export type CaseCommentBody = z.infer<typeof CaseCommentBodySchema>;

export const CaseCommentViewSchema = z.object({
  id: Id,
  caseId: Id,
  author: z.string().min(1),
  body: z.string().min(1),
  createdAt: z.string(),
});
export type CaseCommentView = z.infer<typeof CaseCommentViewSchema>;
export const CaseCommentsResponseSchema = z.object({
  comments: z.array(CaseCommentViewSchema),
});
export type CaseCommentsResponse = z.infer<typeof CaseCommentsResponseSchema>;

export const CaseApprovalRequestBodySchema = z.object({
  note: z.string().max(4000).nullable().optional(),
});
export type CaseApprovalRequestBody = z.infer<typeof CaseApprovalRequestBodySchema>;

export const CaseApprovalDecisionBodySchema = z.object({
  status: z.enum(['approved', 'rejected']),
  note: z.string().max(4000).nullable().optional(),
});
export type CaseApprovalDecisionBody = z.infer<typeof CaseApprovalDecisionBodySchema>;

export const CaseApprovalViewSchema = z.object({
  id: Id,
  caseId: Id,
  status: z.enum(CASE_APPROVAL_STATUSES),
  requestedBy: z.string().min(1),
  decidedBy: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type CaseApprovalView = z.infer<typeof CaseApprovalViewSchema>;
export const CaseApprovalsResponseSchema = z.object({
  approvals: z.array(CaseApprovalViewSchema),
});
export type CaseApprovalsResponse = z.infer<typeof CaseApprovalsResponseSchema>;
