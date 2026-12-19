import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { workspaces } from './dashboard.js';
import {
  CASE_APPROVAL_STATUSES,
  EXPLORATORY_STATUSES,
  MANUAL_RESULT_STATUSES,
  MANUAL_RUN_STATUSES,
  TEST_CASE_PRIORITIES,
  TEST_CASE_STATUSES,
  TEST_CASE_TYPES,
  TEST_PLAN_STATUSES,
} from './vocabularies.js';

/**
 * The Quality Desk domain: manual suites, cases, requirements, plans, manual runs,
 * exploratory sessions, and the link from a manual case to an automated test.
 *
 * This lands as one additive migration, `0070_quality_desk`, because none of the six
 * logical groups has shipped — there is no installed database carrying half of them, so
 * collapsing six unreleased additive migrations into one is safe and keeps the journal
 * honest. See `.kilo/plans/1797068510615-quality-desk-single-migration.md`.
 *
 * **Manual QA is workspace-level.** Every table carries `workspace_id` NOT NULL with a
 * `restrict` key onto `workspaces` and an index leading with it (0028/MNT-17). There is
 * no `project_id`: a manual case belongs to a workspace, and its automated counterpart is
 * named by the existing per-workspace `tests.stable_id`, not by a second identity parser.
 *
 * **Soft delete, append-only history.** `test_cases.deleted_at` is the delete; a case is
 * never hard-deleted, and `test_case_history` is append-only with `UNIQUE(case_id, version)`.
 * A soft-deleted suite name is reusable, hence the partial unique index.
 */

/** One step in a manual case. `expected` is the step-level expectation, if any. */
export interface TestStepRow {
  action: string;
  expected?: string;
}

export const testSuites = pgTable(
  'test_suites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    // Deliberately partial: a soft-deleted name must be reusable, so only live suites
    // collide on (workspace_id, name).
    uniqueIndex('test_suites_workspace_name_unique')
      .on(table.workspaceId, table.name)
      .where(sql`${table.deletedAt} is null`),
    index('test_suites_workspace_created_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const testCases = pgTable(
  'test_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    suiteId: uuid('suite_id').references(() => testSuites.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    steps: jsonb('steps').$type<TestStepRow[]>().notNull().default([]),
    expected: text('expected'),
    priority: text('priority', { enum: TEST_CASE_PRIORITIES }).notNull().default('medium'),
    type: text('type', { enum: TEST_CASE_TYPES }).notNull().default('functional'),
    status: text('status', { enum: TEST_CASE_STATUSES }).notNull().default('draft'),
    owner: text('owner'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().notNull().default({}),
    workflowState: text('workflow_state'),
    version: integer('version').notNull().default(1),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('test_cases_workspace_suite_idx').on(table.workspaceId, table.suiteId),
    index('test_cases_workspace_status_idx').on(table.workspaceId, table.status),
    index('test_cases_workspace_deleted_idx').on(table.workspaceId, table.deletedAt),
    check(
      'test_cases_priority_check',
      sql`${table.priority} in ('critical', 'high', 'medium', 'low')`,
    ),
    check(
      'test_cases_type_check',
      sql`${table.type} in ('functional', 'smoke', 'regression', 'performance', 'security', 'accessibility', 'usability', 'other')`,
    ),
    check(
      'test_cases_status_check',
      sql`${table.status} in ('draft', 'active', 'deprecated', 'archived')`,
    ),
    check('test_cases_version_check', sql`${table.version} >= 1`),
  ],
);

export const testCaseHistory = pgTable(
  'test_case_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => testCases.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    changedBy: text('changed_by'),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('test_case_history_case_version_unique').on(table.caseId, table.version),
    index('test_case_history_workspace_case_idx').on(
      table.workspaceId,
      table.caseId,
      table.changedAt,
    ),
    check('test_case_history_version_check', sql`${table.version} >= 1`),
  ],
);

/**
 * A tenant-defined workflow state for manual cases. `status` is the lifecycle vocabulary
 * (`draft`/`active`/`deprecated`/`archived`); this table carries the process states a team
 * names for itself, and `test_cases.workflow_state` points at one by name.
 */
export const testCaseWorkflowStates = pgTable(
  'test_case_workflow_states',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    label: text('label').notNull(),
    position: integer('position').notNull().default(0),
    terminal: boolean('terminal').notNull().default(false),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('test_case_workflow_states_workspace_name_unique').on(
      table.workspaceId,
      table.name,
    ),
    index('test_case_workflow_states_workspace_position_idx').on(table.workspaceId, table.position),
    check('test_case_workflow_states_position_check', sql`${table.position} >= 0`),
  ],
);

/** A comment on a manual case. Comments are workspace-scoped and cascade with their case. */
export const caseComments = pgTable(
  'case_comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => testCases.id, { onDelete: 'cascade' }),
    author: text('author').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('case_comments_workspace_case_created_idx').on(
      table.workspaceId,
      table.caseId,
      table.createdAt,
    ),
    check('case_comments_body_check', sql`char_length(${table.body}) between 1 and 8000`),
  ],
);

/** A review decision requested on a manual case. Every transition is audited by the API. */
export const caseApprovals = pgTable(
  'case_approvals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => testCases.id, { onDelete: 'cascade' }),
    status: text('status', { enum: CASE_APPROVAL_STATUSES }).notNull().default('pending'),
    requestedBy: text('requested_by').notNull(),
    decidedBy: text('decided_by'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (table) => [
    index('case_approvals_workspace_case_created_idx').on(
      table.workspaceId,
      table.caseId,
      table.createdAt,
    ),
    index('case_approvals_workspace_status_idx').on(table.workspaceId, table.status),
    check(
      'case_approvals_status_check',
      sql`${table.status} in ('pending', 'approved', 'rejected')`,
    ),
  ],
);

export const requirements = pgTable(
  'requirements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    source: text('source').notNull(),
    externalId: text('external_id').notNull(),
    title: text('title').notNull(),
    link: text('link'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('requirements_workspace_source_external_unique').on(
      table.workspaceId,
      table.source,
      table.externalId,
    ),
    index('requirements_workspace_source_idx').on(table.workspaceId, table.source),
  ],
);

export const requirementLinks = pgTable(
  'requirement_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    requirementId: uuid('requirement_id')
      .notNull()
      .references(() => requirements.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => testCases.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('requirement_links_requirement_case_unique').on(table.requirementId, table.caseId),
    index('requirement_links_workspace_requirement_idx').on(table.workspaceId, table.requirementId),
    index('requirement_links_workspace_case_idx').on(table.workspaceId, table.caseId),
  ],
);

export const testPlans = pgTable(
  'test_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    release: text('release'),
    scope: text('scope'),
    startsOn: date('starts_on'),
    endsOn: date('ends_on'),
    owner: text('owner'),
    status: text('status', { enum: TEST_PLAN_STATUSES }).notNull().default('draft'),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('test_plans_workspace_status_idx').on(table.workspaceId, table.status),
    index('test_plans_workspace_release_idx').on(table.workspaceId, table.release),
    check(
      'test_plans_status_check',
      sql`${table.status} in ('draft', 'active', 'completed', 'archived')`,
    ),
    check(
      'test_plans_dates_check',
      sql`${table.endsOn} is null or ${table.startsOn} is null or ${table.endsOn} >= ${table.startsOn}`,
    ),
  ],
);

export const testPlanCases = pgTable(
  'test_plan_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => testPlans.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => testCases.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('test_plan_cases_plan_case_unique').on(table.planId, table.caseId),
    index('test_plan_cases_workspace_plan_idx').on(table.workspaceId, table.planId),
    index('test_plan_cases_workspace_case_idx').on(table.workspaceId, table.caseId),
  ],
);

export const manualRuns = pgTable(
  'manual_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    planId: uuid('plan_id').references(() => testPlans.id, { onDelete: 'set null' }),
    name: text('name'),
    status: text('status', { enum: MANUAL_RUN_STATUSES }).notNull().default('in_progress'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('manual_runs_workspace_plan_idx').on(table.workspaceId, table.planId),
    index('manual_runs_workspace_status_idx').on(table.workspaceId, table.status),
    check(
      'manual_runs_status_check',
      sql`${table.status} in ('in_progress', 'completed', 'abandoned')`,
    ),
  ],
);

export const manualResults = pgTable(
  'manual_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    runId: uuid('run_id')
      .notNull()
      .references(() => manualRuns.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => testCases.id, { onDelete: 'cascade' }),
    status: text('status', { enum: MANUAL_RESULT_STATUSES }).notNull().default('not_run'),
    notes: text('notes'),
    // Artifact ids from the existing artifact store, not a second store of evidence.
    attachments: jsonb('attachments').$type<string[]>().notNull().default([]),
    executedBy: text('executed_by'),
    executedAt: timestamp('executed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('manual_results_run_case_unique').on(table.runId, table.caseId),
    index('manual_results_workspace_run_idx').on(table.workspaceId, table.runId),
    index('manual_results_workspace_case_idx').on(table.workspaceId, table.caseId),
    index('manual_results_workspace_status_idx').on(table.workspaceId, table.status),
    check(
      'manual_results_status_check',
      sql`${table.status} in ('not_run', 'passed', 'failed', 'blocked', 'skipped')`,
    ),
  ],
);

export const exploratorySessions = pgTable(
  'exploratory_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    charter: text('charter').notNull(),
    durationMinutes: integer('duration_minutes'),
    notes: text('notes'),
    findings: jsonb('findings').$type<Record<string, unknown>[]>().notNull().default([]),
    status: text('status', { enum: EXPLORATORY_STATUSES }).notNull().default('active'),
    createdBy: text('created_by'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('exploratory_sessions_workspace_status_idx').on(table.workspaceId, table.status),
    index('exploratory_sessions_workspace_started_idx').on(table.workspaceId, table.startedAt),
    check(
      'exploratory_sessions_status_check',
      sql`${table.status} in ('active', 'completed', 'abandoned')`,
    ),
    check(
      'exploratory_sessions_duration_check',
      sql`${table.durationMinutes} is null or ${table.durationMinutes} >= 0`,
    ),
  ],
);

export const caseAutomationLinks = pgTable(
  'case_automation_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    caseId: uuid('case_id')
      .notNull()
      .references(() => testCases.id, { onDelete: 'cascade' }),
    // The existing per-workspace `tests.stable_id`. A manual-to-automated association,
    // not a second identity parser and not a foreign key.
    testStableId: text('test_stable_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('case_automation_links_case_test_unique').on(table.caseId, table.testStableId),
    index('case_automation_links_workspace_test_idx').on(table.workspaceId, table.testStableId),
    index('case_automation_links_workspace_case_idx').on(table.workspaceId, table.caseId),
  ],
);
