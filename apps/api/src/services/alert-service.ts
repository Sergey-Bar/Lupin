import { and, desc, eq } from 'drizzle-orm';
import { alertEvents, alertRules, projects } from '@lupin/db';
import type {
  AlertEventView,
  AlertRuleBody,
  AlertRulePatch,
  AlertRuleView,
} from '@lupin/shared-contracts';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * Alert rules and their transitions (QA OS W6).
 *
 * A rule is scoped to a project that must belong to the caller's workspace. The evaluator is
 * called by the nightly snapshot after the composite is computed: a rule fires once when the
 * value crosses the threshold, resolves once when it crosses back, and a re-run of the same
 * day inserts nothing because `dedup_key` is unique.
 */
type Options = Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>;

function ruleOf(row: typeof alertRules.$inferSelect): AlertRuleView {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    metric: row.metric,
    comparator: row.comparator as AlertRuleView['comparator'],
    threshold: row.threshold,
    window: row.window,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function eventOf(row: typeof alertEvents.$inferSelect): AlertEventView {
  return {
    id: row.id,
    ruleId: row.ruleId,
    projectId: row.projectId,
    value: row.value,
    firedAt: row.firedAt.toISOString(),
    resolvedAt: row.resolvedAt === null ? null : row.resolvedAt.toISOString(),
  };
}

async function projectOf(options: Options, projectId: string): Promise<void> {
  const [project] = await options.db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, options.workspaceId), eq(projects.id, projectId)))
    .limit(1);
  if (project === undefined) {
    throw new DomainError(ErrorCode.NOT_FOUND, 'No such project in this workspace');
  }
}

async function ruleById(options: Options, id: string): Promise<typeof alertRules.$inferSelect> {
  const [row] = await options.db
    .select()
    .from(alertRules)
    .where(and(eq(alertRules.workspaceId, options.workspaceId), eq(alertRules.id, id)))
    .limit(1);
  if (row === undefined) throw new DomainError(ErrorCode.NOT_FOUND, 'No such alert rule');
  return row;
}

export async function listAlertRules(
  options: Options,
  projectId?: string,
): Promise<AlertRuleView[]> {
  const filters = [
    eq(alertRules.workspaceId, options.workspaceId),
    ...(projectId === undefined ? [] : [eq(alertRules.projectId, projectId)]),
  ];
  const rows = await options.db
    .select()
    .from(alertRules)
    .where(and(...filters))
    .orderBy(desc(alertRules.createdAt));
  return rows.map(ruleOf);
}

export async function createAlertRule(
  options: Options,
  body: AlertRuleBody,
): Promise<AlertRuleView> {
  await projectOf(options, body.projectId);
  const [existing] = await options.db
    .select({ id: alertRules.id })
    .from(alertRules)
    .where(
      and(
        eq(alertRules.workspaceId, options.workspaceId),
        eq(alertRules.projectId, body.projectId),
        eq(alertRules.name, body.name),
      ),
    )
    .limit(1);
  if (existing !== undefined) {
    throw new DomainError(ErrorCode.CONFLICT, `An alert rule named "${body.name}" already exists`);
  }
  const [row] = await options.db
    .insert(alertRules)
    .values({ workspaceId: options.workspaceId, ...body })
    .returning();
  if (row === undefined) throw new Error('the alert rule insert returned no row');
  return ruleOf(row);
}

export async function updateAlertRule(
  options: Options,
  id: string,
  patch: AlertRulePatch,
): Promise<AlertRuleView> {
  await ruleById(options, id);
  if (patch.projectId !== undefined) await projectOf(options, patch.projectId);
  const [row] = await options.db
    .update(alertRules)
    .set({
      ...(patch.projectId === undefined ? {} : { projectId: patch.projectId }),
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.comparator === undefined ? {} : { comparator: patch.comparator }),
      ...(patch.threshold === undefined ? {} : { threshold: patch.threshold }),
      ...(patch.window === undefined ? {} : { window: patch.window }),
      ...(patch.enabled === undefined ? {} : { enabled: patch.enabled }),
      updatedAt: new Date(),
    })
    .where(and(eq(alertRules.workspaceId, options.workspaceId), eq(alertRules.id, id)))
    .returning();
  if (row === undefined) throw new Error('the alert rule update returned no row');
  return ruleOf(row);
}

export async function deleteAlertRule(options: Options, id: string): Promise<void> {
  await ruleById(options, id);
  await options.db
    .delete(alertRules)
    .where(and(eq(alertRules.workspaceId, options.workspaceId), eq(alertRules.id, id)));
}

/** The transition page the route returns when it is not asked for a size. */
const ALERT_EVENT_PAGE = 100;

export async function listAlertEvents(
  options: Options,
  projectId: string,
  limit = ALERT_EVENT_PAGE,
): Promise<{ events: AlertEventView[]; truncated: boolean }> {
  // One row past the page tells the reader whether it was cut, without a count query. The
  // page is newest-first and bounded: every evaluation appends, so an unbounded read here
  // grows with the project's age, not with anything the screen shows.
  const rows = await options.db
    .select()
    .from(alertEvents)
    .where(
      and(eq(alertEvents.workspaceId, options.workspaceId), eq(alertEvents.projectId, projectId)),
    )
    .orderBy(desc(alertEvents.firedAt))
    .limit(limit + 1);
  return { events: rows.slice(0, limit).map(eventOf), truncated: rows.length > limit };
}

/** Fire or resolve each enabled rule for the project, given the composite just computed. */
export async function evaluateProjectAlerts(
  options: Options,
  projectId: string,
  value: number,
  now: Date,
): Promise<void> {
  const rules = await options.db
    .select()
    .from(alertRules)
    .where(
      and(
        eq(alertRules.workspaceId, options.workspaceId),
        eq(alertRules.projectId, projectId),
        eq(alertRules.enabled, true),
      ),
    );
  const day = now.toISOString().slice(0, 10);
  for (const rule of rules) {
    const triggered =
      rule.comparator === 'above' ? value >= rule.threshold : value <= rule.threshold;
    const [latest] = await options.db
      .select()
      .from(alertEvents)
      .where(and(eq(alertEvents.workspaceId, options.workspaceId), eq(alertEvents.ruleId, rule.id)))
      .orderBy(desc(alertEvents.firedAt))
      .limit(1);
    const open = latest !== undefined && latest.resolvedAt === null;
    if (triggered && !open) {
      await options.db
        .insert(alertEvents)
        .values({
          workspaceId: options.workspaceId,
          ruleId: rule.id,
          projectId,
          value,
          firedAt: now,
          dedupKey: `${rule.id}:${day}`,
        })
        .onConflictDoNothing();
    }
    if (!triggered && open) {
      await options.db
        .update(alertEvents)
        .set({ resolvedAt: now })
        .where(eq(alertEvents.id, latest.id));
    }
  }
}
