import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import {
  caseApprovals,
  caseAutomationLinks,
  caseComments,
  exploratorySessions,
  manualResults,
  manualRuns,
  requirementLinks,
  requirements,
  testCaseHistory,
  testCases,
  testCaseWorkflowStates,
  testPlanCases,
  testPlans,
  testSuites,
} from '@lupin/db';
import {
  AutomationLinkBodySchema,
  CaseApprovalDecisionBodySchema,
  CaseApprovalRequestBodySchema,
  CaseCommentBodySchema,
  ExploratoryBodySchema,
  ManualResultBodySchema,
  ManualRunBodySchema,
  ManualRunStatusBodySchema,
  PlanBodySchema,
  PlanCaseBodySchema,
  RequirementBodySchema,
  RequirementLinkBodySchema,
  TestCaseBodySchema,
  TestCasePatchSchema,
  WorkflowStateBodySchema,
} from '@lupin/shared-contracts';
import { z } from 'zod/v4';

import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { audit } from '../services/access-service.js';
import type { ProjectRegistryServiceOptions } from '../services/project-registry-service.js';

/**
 * The Quality Desk API (QA OS W4): suites, cases, requirements, plans, manual runs and
 * results, exploratory sessions, and the two links that make traceability real.
 *
 * The domain is **workspace-level** — a manual case is not a project's property — and every
 * query carries `workspace_id` from the composition rather than from the caller. Deleting a
 * case is a soft delete: the row keeps its `deleted_at`, the history table keeps every
 * version, and a read of the case still returns it.
 *
 * Writes are operator routes; reads are viewer routes. The route factory receives the guards
 * from `projects.ts`, where the composition already builds them, rather than creating a
 * second authority for who may write.
 */
export interface QualityDeskRouteOptions {
  options: Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>;
  viewer: MiddlewareHandler;
  operator: MiddlewareHandler;
  readJson: (context: Context) => Promise<unknown>;
  /** Who performed a write. Absent: the role name, for tests and old compositions. */
  actorOf?: (context: Context) => Promise<string>;
}

type Database = Pick<ProjectRegistryServiceOptions, 'db'>['db'];

function bodyOf<T extends z.ZodType>(schema: T, value: unknown, message: string): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new DomainError(ErrorCode.INVALID_REQUEST_BODY, message, {
      details: { issues: parsed.error.issues },
    });
  }
  return parsed.data;
}

function notFound(message: string): never {
  throw new DomainError(ErrorCode.NOT_FOUND, message);
}

async function caseOf(db: Database, workspaceId: string, id: string) {
  const [row] = await db
    .select()
    .from(testCases)
    .where(and(eq(testCases.workspaceId, workspaceId), eq(testCases.id, id)))
    .limit(1);
  if (row === undefined) notFound('No such test case');
  return row;
}

/** A suite a case may be filed under; a suite from another workspace is a 404. */
async function suiteOf(db: Database, workspaceId: string, id: string) {
  const [row] = await db
    .select({ id: testSuites.id })
    .from(testSuites)
    .where(and(eq(testSuites.workspaceId, workspaceId), eq(testSuites.id, id)))
    .limit(1);
  if (row === undefined) notFound('No such test suite');
  return row;
}

/** A plan a manual run may execute; a plan from another workspace is a 404. */
async function planOf(db: Database, workspaceId: string, id: string) {
  const [row] = await db
    .select({ id: testPlans.id })
    .from(testPlans)
    .where(and(eq(testPlans.workspaceId, workspaceId), eq(testPlans.id, id)))
    .limit(1);
  if (row === undefined) notFound('No such test plan');
  return row;
}

/** A custom workflow state a case may move to; a name from another workspace is refused. */
async function assertWorkflowState(
  db: Database,
  workspaceId: string,
  name: string | null | undefined,
): Promise<void> {
  if (name === null || name === undefined) return;
  const [row] = await db
    .select({ id: testCaseWorkflowStates.id })
    .from(testCaseWorkflowStates)
    .where(
      and(
        eq(testCaseWorkflowStates.workspaceId, workspaceId),
        eq(testCaseWorkflowStates.name, name),
      ),
    )
    .limit(1);
  if (row === undefined) {
    throw new DomainError(ErrorCode.INVALID_REQUEST_BODY, 'No such workflow state');
  }
}

async function approvalOf(db: Database, workspaceId: string, caseId: string, id: string) {
  const [row] = await db
    .select()
    .from(caseApprovals)
    .where(
      and(
        eq(caseApprovals.workspaceId, workspaceId),
        eq(caseApprovals.caseId, caseId),
        eq(caseApprovals.id, id),
      ),
    )
    .limit(1);
  if (row === undefined) notFound('No such case approval');
  return row;
}

async function recordHistory(
  db: Database,
  workspaceId: string,
  row: typeof testCases.$inferSelect,
  changedBy: string | null,
): Promise<void> {
  await db.insert(testCaseHistory).values({
    workspaceId,
    caseId: row.id,
    version: row.version,
    snapshot: row as unknown as Record<string, unknown>,
    changedBy,
  });
}

const CASE_DIFF_FIELDS = [
  'suiteId',
  'title',
  'steps',
  'expected',
  'priority',
  'type',
  'status',
  'owner',
  'tags',
  'customFields',
  'workflowState',
  'deletedAt',
] as const;

export interface CaseFieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

/**
 * What changed between two stored versions of a case, field by field.
 *
 * The snapshot is the whole row, so the diff names only the fields a person edits or a soft
 * delete stamps; `version`, `updatedAt` and the identity columns change on every write and
 * would turn every version into noise. Null and a missing key compare equal, because a row
 * written before a column existed had no value rather than a different one.
 */
export function diffCaseSnapshots(
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
): CaseFieldChange[] {
  const changes: CaseFieldChange[] = [];
  for (const field of CASE_DIFF_FIELDS) {
    const previous = before?.[field] ?? null;
    const current = after[field] ?? null;
    if (JSON.stringify(previous) !== JSON.stringify(current)) {
      changes.push({ field, before: previous, after: current });
    }
  }
  return changes;
}

export function registerQualityDeskRoutes(app: Hono, route: QualityDeskRouteOptions): void {
  const { db, workspaceId } = route.options;
  const actorOf = route.actorOf ?? (async () => 'operator');

  // Suites
  app.get('/api/v1/suites', route.viewer, async (context) => {
    const suites = await db
      .select()
      .from(testSuites)
      .where(and(eq(testSuites.workspaceId, workspaceId), isNull(testSuites.deletedAt)))
      .orderBy(desc(testSuites.createdAt));
    return context.json({ suites });
  });

  app.post('/api/v1/suites', route.operator, async (context) => {
    const body = bodyOf(
      z.object({
        name: z.string().min(1).max(200),
        description: z.string().max(2000).nullable().optional(),
      }),
      await route.readJson(context),
      'A suite needs a name',
    );
    const [row] = await db
      .insert(testSuites)
      .values({ workspaceId, name: body.name, description: body.description ?? null })
      .returning();
    return context.json(row, 201);
  });

  // Cases
  app.get('/api/v1/cases', route.viewer, async (context) => {
    const suiteId = context.req.query('suiteId');
    const includeDeleted = context.req.query('includeDeleted') === 'true';
    const filters = [
      eq(testCases.workspaceId, workspaceId),
      ...(includeDeleted ? [] : [isNull(testCases.deletedAt)]),
      ...(suiteId === undefined || suiteId === '' ? [] : [eq(testCases.suiteId, suiteId)]),
    ];
    const cases = await db
      .select()
      .from(testCases)
      .where(and(...filters))
      .orderBy(desc(testCases.createdAt));
    return context.json({ cases });
  });

  app.post('/api/v1/cases', route.operator, async (context) => {
    const body = bodyOf(TestCaseBodySchema, await route.readJson(context), 'A case needs a title');
    if (body.suiteId !== null && body.suiteId !== undefined) {
      await suiteOf(db, workspaceId, body.suiteId);
    }
    await assertWorkflowState(db, workspaceId, body.workflowState);
    const [row] = await db
      .insert(testCases)
      .values({ workspaceId, ...body })
      .returning();
    if (row === undefined) throw new Error('the case insert returned no row');
    await recordHistory(db, workspaceId, row, await actorOf(context));
    return context.json(row, 201);
  });

  app.get('/api/v1/cases/:id', route.viewer, async (context) => {
    const row = await caseOf(db, workspaceId, context.req.param('id'));
    const history = await db
      .select()
      .from(testCaseHistory)
      .where(and(eq(testCaseHistory.workspaceId, workspaceId), eq(testCaseHistory.caseId, row.id)))
      .orderBy(desc(testCaseHistory.version));
    const automation = await db
      .select()
      .from(caseAutomationLinks)
      .where(
        and(
          eq(caseAutomationLinks.workspaceId, workspaceId),
          eq(caseAutomationLinks.caseId, row.id),
        ),
      );
    const withDiffs = history.map((entry, index) => ({
      ...entry,
      diff: diffCaseSnapshots(
        (history[index + 1]?.snapshot as Record<string, unknown> | undefined) ?? null,
        entry.snapshot as Record<string, unknown>,
      ),
    }));
    return context.json({ case: row, history: withDiffs, automationLinks: automation });
  });

  app.patch('/api/v1/cases/:id', route.operator, async (context) => {
    const existing = await caseOf(db, workspaceId, context.req.param('id'));
    const patch = bodyOf(
      TestCasePatchSchema,
      await route.readJson(context),
      'A case update carries fields to change',
    );
    if (patch.suiteId !== undefined && patch.suiteId !== null) {
      await suiteOf(db, workspaceId, patch.suiteId);
    }
    await assertWorkflowState(db, workspaceId, patch.workflowState);
    const [row] = await db
      .update(testCases)
      .set({ ...patch, version: existing.version + 1, updatedAt: new Date() })
      .where(and(eq(testCases.workspaceId, workspaceId), eq(testCases.id, existing.id)))
      .returning();
    if (row === undefined) throw new Error('the case update returned no row');
    await recordHistory(db, workspaceId, row, await actorOf(context));
    return context.json(row);
  });

  app.delete('/api/v1/cases/:id', route.operator, async (context) => {
    const existing = await caseOf(db, workspaceId, context.req.param('id'));
    const now = new Date();
    const [row] = await db
      .update(testCases)
      .set({ deletedAt: now, updatedAt: now, version: existing.version + 1 })
      .where(and(eq(testCases.workspaceId, workspaceId), eq(testCases.id, existing.id)))
      .returning();
    if (row !== undefined) await recordHistory(db, workspaceId, row, await actorOf(context));
    return context.body(null, 204);
  });

  app.post('/api/v1/cases/:id/automation-links', route.operator, async (context) => {
    const row = await caseOf(db, workspaceId, context.req.param('id'));
    const body = bodyOf(
      AutomationLinkBodySchema,
      await route.readJson(context),
      'An automation link needs the test stable id',
    );
    const [link] = await db
      .insert(caseAutomationLinks)
      .values({ workspaceId, caseId: row.id, testStableId: body.testStableId })
      .onConflictDoNothing()
      .returning();
    return context.json(link ?? { caseId: row.id, testStableId: body.testStableId }, 201);
  });

  // Custom workflow states and collaboration on cases (T1/T5).
  app.get('/api/v1/case-workflow-states', route.viewer, async (context) => {
    const states = await db
      .select()
      .from(testCaseWorkflowStates)
      .where(eq(testCaseWorkflowStates.workspaceId, workspaceId))
      .orderBy(testCaseWorkflowStates.position, testCaseWorkflowStates.name);
    return context.json({ states });
  });

  app.post('/api/v1/case-workflow-states', route.operator, async (context) => {
    const body = bodyOf(
      WorkflowStateBodySchema,
      await route.readJson(context),
      'A workflow state needs a name and a label',
    );
    const [existing] = await db
      .select({ id: testCaseWorkflowStates.id })
      .from(testCaseWorkflowStates)
      .where(
        and(
          eq(testCaseWorkflowStates.workspaceId, workspaceId),
          eq(testCaseWorkflowStates.name, body.name),
        ),
      )
      .limit(1);
    if (existing !== undefined) {
      throw new DomainError(ErrorCode.CONFLICT, 'A workflow state with that name already exists');
    }
    const actor = await actorOf(context);
    const [row] = await db
      .insert(testCaseWorkflowStates)
      .values({ workspaceId, ...body, createdBy: actor })
      .returning();
    if (row === undefined) throw new Error('the workflow state insert returned no row');
    await audit(route.options, {
      actor,
      action: 'case.workflow-state.create',
      resourceType: 'test_case_workflow_state',
      resourceId: row.id,
      details: { name: row.name, terminal: row.terminal },
    });
    return context.json(row, 201);
  });

  app.get('/api/v1/cases/:id/comments', route.viewer, async (context) => {
    const caseRow = await caseOf(db, workspaceId, context.req.param('id'));
    const comments = await db
      .select()
      .from(caseComments)
      .where(and(eq(caseComments.workspaceId, workspaceId), eq(caseComments.caseId, caseRow.id)))
      .orderBy(caseComments.createdAt);
    return context.json({ comments });
  });

  app.post('/api/v1/cases/:id/comments', route.operator, async (context) => {
    const caseRow = await caseOf(db, workspaceId, context.req.param('id'));
    const body = bodyOf(
      CaseCommentBodySchema,
      await route.readJson(context),
      'A comment needs a body',
    );
    const author = await actorOf(context);
    const [row] = await db
      .insert(caseComments)
      .values({ workspaceId, caseId: caseRow.id, author, body: body.body })
      .returning();
    if (row === undefined) throw new Error('the comment insert returned no row');
    await audit(route.options, {
      actor: author,
      action: 'case.comment.create',
      resourceType: 'test_case',
      resourceId: caseRow.id,
      details: { commentId: row.id },
    });
    return context.json(row, 201);
  });

  app.get('/api/v1/cases/:id/approvals', route.viewer, async (context) => {
    const caseRow = await caseOf(db, workspaceId, context.req.param('id'));
    const approvals = await db
      .select()
      .from(caseApprovals)
      .where(and(eq(caseApprovals.workspaceId, workspaceId), eq(caseApprovals.caseId, caseRow.id)))
      .orderBy(desc(caseApprovals.createdAt));
    return context.json({ approvals });
  });

  app.post('/api/v1/cases/:id/approvals', route.operator, async (context) => {
    const caseRow = await caseOf(db, workspaceId, context.req.param('id'));
    const body = bodyOf(
      CaseApprovalRequestBodySchema,
      await route.readJson(context),
      'An approval request may carry a note',
    );
    const requestedBy = await actorOf(context);
    const [row] = await db
      .insert(caseApprovals)
      .values({
        workspaceId,
        caseId: caseRow.id,
        requestedBy,
        note: body.note ?? null,
      })
      .returning();
    if (row === undefined) throw new Error('the approval insert returned no row');
    await audit(route.options, {
      actor: requestedBy,
      action: 'case.approval.request',
      resourceType: 'test_case',
      resourceId: caseRow.id,
      details: { approvalId: row.id },
    });
    return context.json(row, 201);
  });

  app.post('/api/v1/cases/:id/approvals/:approvalId/decision', route.operator, async (context) => {
    const caseRow = await caseOf(db, workspaceId, context.req.param('id'));
    const approval = await approvalOf(db, workspaceId, caseRow.id, context.req.param('approvalId'));
    if (approval.status !== 'pending') {
      throw new DomainError(ErrorCode.CONFLICT, 'This approval has already been decided');
    }
    const body = bodyOf(
      CaseApprovalDecisionBodySchema,
      await route.readJson(context),
      'An approval decision is approved or rejected',
    );
    const actor = await actorOf(context);
    const [row] = await db
      .update(caseApprovals)
      .set({
        status: body.status,
        decidedBy: actor,
        note: body.note ?? approval.note,
        decidedAt: new Date(),
      })
      .where(
        and(
          eq(caseApprovals.workspaceId, workspaceId),
          eq(caseApprovals.id, approval.id),
          eq(caseApprovals.status, 'pending'),
        ),
      )
      .returning();
    if (row === undefined) throw new DomainError(ErrorCode.CONFLICT, 'This approval was decided');
    await audit(route.options, {
      actor,
      action: 'case.approval.decision',
      resourceType: 'test_case',
      resourceId: caseRow.id,
      details: { approvalId: row.id, status: body.status },
    });
    return context.json(row);
  });

  // Requirements
  app.get('/api/v1/requirements', route.viewer, async (context) => {
    const rows = await db
      .select()
      .from(requirements)
      .where(eq(requirements.workspaceId, workspaceId))
      .orderBy(desc(requirements.createdAt));
    return context.json({ requirements: rows });
  });

  app.post('/api/v1/requirements', route.operator, async (context) => {
    const body = bodyOf(
      RequirementBodySchema,
      await route.readJson(context),
      'A requirement needs a source, an external id and a title',
    );
    const [row] = await db
      .insert(requirements)
      .values({ workspaceId, ...body })
      .returning();
    return context.json(row, 201);
  });

  app.post('/api/v1/requirements/:id/links', route.operator, async (context) => {
    const requirementId = context.req.param('id');
    const [requirement] = await db
      .select()
      .from(requirements)
      .where(and(eq(requirements.workspaceId, workspaceId), eq(requirements.id, requirementId)))
      .limit(1);
    if (requirement === undefined) notFound('No such requirement');
    const body = bodyOf(
      RequirementLinkBodySchema,
      await route.readJson(context),
      'A requirement link needs a case id',
    );
    await caseOf(db, workspaceId, body.caseId);
    await db
      .insert(requirementLinks)
      .values({ workspaceId, requirementId, caseId: body.caseId })
      .onConflictDoNothing();
    return context.json({ requirementId, caseId: body.caseId }, 201);
  });

  // Plans
  app.get('/api/v1/plans', route.viewer, async (context) => {
    const rows = await db
      .select()
      .from(testPlans)
      .where(eq(testPlans.workspaceId, workspaceId))
      .orderBy(desc(testPlans.createdAt));
    return context.json({ plans: rows });
  });

  app.post('/api/v1/plans', route.operator, async (context) => {
    const body = bodyOf(PlanBodySchema, await route.readJson(context), 'A plan needs a name');
    const [row] = await db
      .insert(testPlans)
      .values({ workspaceId, ...body })
      .returning();
    return context.json(row, 201);
  });

  app.get('/api/v1/plans/:id', route.viewer, async (context) => {
    const [plan] = await db
      .select()
      .from(testPlans)
      .where(and(eq(testPlans.workspaceId, workspaceId), eq(testPlans.id, context.req.param('id'))))
      .limit(1);
    if (plan === undefined) notFound('No such test plan');
    const cases = await db
      .select({ case: testCases })
      .from(testCases)
      .innerJoin(testPlanCases, eq(testPlanCases.caseId, testCases.id))
      .where(
        and(
          eq(testCases.workspaceId, workspaceId),
          eq(testPlanCases.workspaceId, workspaceId),
          eq(testPlanCases.planId, plan.id),
        ),
      );
    return context.json({ plan, cases: cases.map((row) => row.case) });
  });

  app.post('/api/v1/plans/:id/cases', route.operator, async (context) => {
    const [plan] = await db
      .select()
      .from(testPlans)
      .where(and(eq(testPlans.workspaceId, workspaceId), eq(testPlans.id, context.req.param('id'))))
      .limit(1);
    if (plan === undefined) notFound('No such test plan');
    const body = bodyOf(
      PlanCaseBodySchema,
      await route.readJson(context),
      'A plan case needs a case id',
    );
    await caseOf(db, workspaceId, body.caseId);
    await db
      .insert(testPlanCases)
      .values({ workspaceId, planId: plan.id, caseId: body.caseId })
      .onConflictDoNothing();
    return context.json({ planId: plan.id, caseId: body.caseId }, 201);
  });

  // Manual runs and results
  app.post('/api/v1/manual-runs', route.operator, async (context) => {
    const body = bodyOf(
      ManualRunBodySchema,
      await route.readJson(context),
      'A manual run body is required',
    );
    if (body.planId !== null && body.planId !== undefined) {
      await planOf(db, workspaceId, body.planId);
    }
    const [row] = await db
      .insert(manualRuns)
      .values({ workspaceId, planId: body.planId ?? null, name: body.name ?? null })
      .returning();
    return context.json(row, 201);
  });

  app.get('/api/v1/manual-runs/:id', route.viewer, async (context) => {
    const [run] = await db
      .select()
      .from(manualRuns)
      .where(
        and(eq(manualRuns.workspaceId, workspaceId), eq(manualRuns.id, context.req.param('id'))),
      )
      .limit(1);
    if (run === undefined) notFound('No such manual run');
    const results = await db
      .select()
      .from(manualResults)
      .where(and(eq(manualResults.workspaceId, workspaceId), eq(manualResults.runId, run.id)));
    return context.json({ run, results });
  });

  app.patch('/api/v1/manual-runs/:id', route.operator, async (context) => {
    const [run] = await db
      .select()
      .from(manualRuns)
      .where(
        and(eq(manualRuns.workspaceId, workspaceId), eq(manualRuns.id, context.req.param('id'))),
      )
      .limit(1);
    if (run === undefined) notFound('No such manual run');
    const body = bodyOf(
      ManualRunStatusBodySchema,
      await route.readJson(context),
      'A manual run update carries a status',
    );
    const [row] = await db
      .update(manualRuns)
      .set({
        status: body.status,
        finishedAt: body.status === 'in_progress' ? null : new Date(),
      })
      .where(eq(manualRuns.id, run.id))
      .returning();
    return context.json(row);
  });

  app.post('/api/v1/manual-runs/:id/results', route.operator, async (context) => {
    const [run] = await db
      .select()
      .from(manualRuns)
      .where(
        and(eq(manualRuns.workspaceId, workspaceId), eq(manualRuns.id, context.req.param('id'))),
      )
      .limit(1);
    if (run === undefined) notFound('No such manual run');
    const body = bodyOf(
      ManualResultBodySchema,
      await route.readJson(context),
      'A manual result needs a case and a status',
    );
    await caseOf(db, workspaceId, body.caseId);
    const executedAt = body.status === 'not_run' ? null : new Date();
    const [row] = await db
      .insert(manualResults)
      .values({
        workspaceId,
        runId: run.id,
        caseId: body.caseId,
        status: body.status,
        notes: body.notes ?? null,
        attachments: body.attachments,
        executedBy: body.executedBy ?? null,
        executedAt,
      })
      .onConflictDoUpdate({
        target: [manualResults.runId, manualResults.caseId],
        set: {
          status: body.status,
          notes: body.notes ?? null,
          attachments: body.attachments,
          executedBy: body.executedBy ?? null,
          executedAt,
        },
      })
      .returning();
    return context.json(row, 201);
  });

  // Exploratory sessions
  app.get('/api/v1/exploratory', route.viewer, async (context) => {
    const rows = await db
      .select()
      .from(exploratorySessions)
      .where(eq(exploratorySessions.workspaceId, workspaceId))
      .orderBy(desc(exploratorySessions.startedAt));
    return context.json({ sessions: rows });
  });

  app.post('/api/v1/exploratory', route.operator, async (context) => {
    const body = bodyOf(
      ExploratoryBodySchema,
      await route.readJson(context),
      'An exploratory session needs a charter',
    );
    const [row] = await db
      .insert(exploratorySessions)
      .values({ workspaceId, ...body, startedAt: new Date() })
      .returning();
    return context.json(row, 201);
  });

  // Traceability: requirement -> cases -> latest manual result and automated tests.
  app.get('/api/v1/traceability', route.viewer, async (context) => {
    const [requirementRows, linkRows, caseRows, automationRows, resultRows] = await Promise.all([
      db.select().from(requirements).where(eq(requirements.workspaceId, workspaceId)),
      db.select().from(requirementLinks).where(eq(requirementLinks.workspaceId, workspaceId)),
      db.select().from(testCases).where(eq(testCases.workspaceId, workspaceId)),
      db.select().from(caseAutomationLinks).where(eq(caseAutomationLinks.workspaceId, workspaceId)),
      db.select().from(manualResults).where(eq(manualResults.workspaceId, workspaceId)),
    ]);
    const caseById = new Map(caseRows.map((row) => [row.id, row]));
    const latestResult = new Map<string, typeof manualResults.$inferSelect>();
    for (const result of resultRows) {
      const existing = latestResult.get(result.caseId);
      if (
        existing === undefined ||
        (result.executedAt ?? result.createdAt).getTime() >=
          (existing.executedAt ?? existing.createdAt).getTime()
      ) {
        latestResult.set(result.caseId, result);
      }
    }
    const automated = new Map<string, string[]>();
    for (const link of automationRows) {
      automated.set(link.caseId, [...(automated.get(link.caseId) ?? []), link.testStableId]);
    }
    const matrix = requirementRows.map((requirement) => {
      const cases = linkRows
        .filter((link) => link.requirementId === requirement.id)
        .map((link) => caseById.get(link.caseId))
        .filter((row): row is NonNullable<typeof row> => row !== undefined)
        .map((row) => ({
          id: row.id,
          title: row.title,
          status: row.status,
          deleted: row.deletedAt !== null,
          latestResult: latestResult.get(row.id)?.status ?? null,
          automatedTests: automated.get(row.id) ?? [],
        }));
      return {
        id: requirement.id,
        source: requirement.source,
        externalId: requirement.externalId,
        title: requirement.title,
        link: requirement.link,
        cases,
      };
    });
    const linkedCases = new Set(linkRows.map((link) => link.caseId));
    return context.json({
      requirements: matrix,
      gaps: {
        requirementsWithoutCases: matrix
          .filter((requirement) => requirement.cases.length === 0)
          .map((requirement) => requirement.id),
        casesWithoutRequirement: caseRows
          .filter((row) => row.deletedAt === null && !linkedCases.has(row.id))
          .map((row) => row.id),
        casesWithoutResult: caseRows
          .filter((row) => row.deletedAt === null && !latestResult.has(row.id))
          .map((row) => row.id),
      },
    });
  });
}
