import { and, desc, eq } from 'drizzle-orm';
import { dashboards, projects } from '@lupin/db';
import type { DashboardBody, DashboardPatch, DashboardView } from '@lupin/shared-contracts';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * Saved dashboards (QA OS W6).
 *
 * The workspace is the boundary on every statement, and a project attached to a dashboard
 * must belong to the same workspace: a foreign project id in the body is a 404, not a row
 * that points across tenants. A slug collision is a 409 with the slug named — two dashboards
 * with one address is a conflict, not a database error the user has to decode.
 */
type Options = Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>;

function viewOf(row: typeof dashboards.$inferSelect): DashboardView {
  const config = row.config as { widgets?: unknown };
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    slug: row.slug,
    config: {
      widgets: Array.isArray(config.widgets)
        ? (config.widgets as DashboardView['config']['widgets'])
        : [],
    },
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function assertProjectInWorkspace(
  options: Options,
  projectId: string | null | undefined,
): Promise<void> {
  if (projectId === null || projectId === undefined) return;
  const [project] = await options.db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.workspaceId, options.workspaceId), eq(projects.id, projectId)))
    .limit(1);
  if (project === undefined) {
    throw new DomainError(ErrorCode.NOT_FOUND, 'No such project in this workspace');
  }
}

async function assertSlugFree(
  options: Options,
  slug: string,
  exceptId: string | null,
): Promise<void> {
  const [existing] = await options.db
    .select({ id: dashboards.id })
    .from(dashboards)
    .where(and(eq(dashboards.workspaceId, options.workspaceId), eq(dashboards.slug, slug)))
    .limit(1);
  if (existing !== undefined && existing.id !== exceptId) {
    throw new DomainError(ErrorCode.CONFLICT, `A dashboard with slug "${slug}" already exists`);
  }
}

export async function listDashboards(
  options: Options,
  projectId?: string,
): Promise<DashboardView[]> {
  const filters = [
    eq(dashboards.workspaceId, options.workspaceId),
    ...(projectId === undefined ? [] : [eq(dashboards.projectId, projectId)]),
  ];
  const rows = await options.db
    .select()
    .from(dashboards)
    .where(and(...filters))
    .orderBy(desc(dashboards.updatedAt));
  return rows.map(viewOf);
}

export async function getDashboard(options: Options, id: string): Promise<DashboardView> {
  const [row] = await options.db
    .select()
    .from(dashboards)
    .where(and(eq(dashboards.workspaceId, options.workspaceId), eq(dashboards.id, id)))
    .limit(1);
  if (row === undefined) throw new DomainError(ErrorCode.NOT_FOUND, 'No such dashboard');
  return viewOf(row);
}

export async function createDashboard(
  options: Options,
  body: DashboardBody,
): Promise<DashboardView> {
  await assertProjectInWorkspace(options, body.projectId);
  await assertSlugFree(options, body.slug, null);
  const [row] = await options.db
    .insert(dashboards)
    .values({
      workspaceId: options.workspaceId,
      projectId: body.projectId ?? null,
      name: body.name,
      slug: body.slug,
      config: { widgets: body.widgets },
    })
    .returning();
  if (row === undefined) throw new Error('the dashboard insert returned no row');
  return viewOf(row);
}

export async function updateDashboard(
  options: Options,
  id: string,
  patch: DashboardPatch,
): Promise<DashboardView> {
  const existing = await getDashboard(options, id);
  if (patch.projectId !== undefined) await assertProjectInWorkspace(options, patch.projectId);
  if (patch.slug !== undefined) await assertSlugFree(options, patch.slug, id);
  const [row] = await options.db
    .update(dashboards)
    .set({
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.slug === undefined ? {} : { slug: patch.slug }),
      ...(patch.projectId === undefined ? {} : { projectId: patch.projectId }),
      ...(patch.widgets === undefined ? {} : { config: { widgets: patch.widgets } }),
      updatedAt: new Date(),
    })
    .where(and(eq(dashboards.workspaceId, options.workspaceId), eq(dashboards.id, existing.id)))
    .returning();
  if (row === undefined) throw new Error('the dashboard update returned no row');
  return viewOf(row);
}

export async function deleteDashboard(options: Options, id: string): Promise<void> {
  await getDashboard(options, id);
  await options.db
    .delete(dashboards)
    .where(and(eq(dashboards.workspaceId, options.workspaceId), eq(dashboards.id, id)));
}
