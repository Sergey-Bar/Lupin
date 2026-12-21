import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { withErrorBoundary } from '../test-support/error-boundary-app.js';
import * as schema from '@lupin/db';
import { migratedDatabase } from '../test-support/migrated-database.js';
import { registerQualityDeskRoutes } from './quality-desk.js';

/**
 * The W4 acceptance flow: a plan is created, a case is linked to a requirement and an
 * automated test, an operator records a manual result, the traceability matrix shows the same
 * result, and deleting the case keeps its history.
 */
const pass: MiddlewareHandler = async (_context, next) => {
  await next();
};
const readJson = async (context: { req: { json: () => Promise<unknown> } }) => {
  try {
    return await context.req.json();
  } catch {
    return null;
  }
};

function app(db: unknown, workspaceId = 'ws-1'): Hono {
  const routes = new Hono();
  registerQualityDeskRoutes(routes, {
    options: { db: db as never, workspaceId },
    viewer: pass,
    operator: pass,
    readJson: readJson as never,
    actorOf: async () => 'user:operator',
  });
  return withErrorBoundary(routes);
}

function post(routes: Hono, path: string, body: unknown) {
  return routes.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe('the Quality Desk acceptance flow', () => {
  it('links a plan, a case, a requirement and an automated test, and keeps history on delete', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = app(db);

      const requirement = await json<{ id: string }>(
        await post(routes, '/api/v1/requirements', {
          source: 'github',
          externalId: 'ISSUE-1',
          title: 'Checkout accepts a card',
        }),
      );
      const created = await json<{ id: string; version: number }>(
        await post(routes, '/api/v1/cases', {
          title: 'Checkout with a valid card',
          steps: [{ action: 'Open checkout' }, { action: 'Pay' }],
          priority: 'high',
          type: 'smoke',
          status: 'active',
          tags: ['checkout'],
        }),
      );
      expect(created.version).toBe(1);

      const suite = await json<{ id: string }>(
        await post(routes, '/api/v1/suites', { name: 'Checkout' }),
      );
      const suites = await json<{ suites: Array<{ id: string }> }>(
        await routes.request('/api/v1/suites'),
      );
      expect(suites.suites.map((item) => item.id)).toContain(suite.id);

      const plan = await json<{ id: string }>(
        await post(routes, '/api/v1/plans', { name: 'Release 6.0', status: 'active' }),
      );
      const plans = await json<{ plans: Array<{ id: string }> }>(
        await routes.request('/api/v1/plans'),
      );
      expect(plans.plans.map((item) => item.id)).toContain(plan.id);
      expect((await routes.request(`/api/v1/plans/${plan.id}`)).status).toBe(200);
      const filed = await routes.request(`/api/v1/cases/${created.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ suiteId: suite.id }),
      });
      expect(filed.status).toBe(200);
      expect(
        (await post(routes, `/api/v1/plans/${plan.id}/cases`, { caseId: created.id })).status,
      ).toBe(201);
      expect(
        (
          await post(routes, `/api/v1/requirements/${requirement.id}/links`, {
            caseId: created.id,
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await post(routes, `/api/v1/cases/${created.id}/automation-links`, {
            testStableId: 'checkout.spec.ts::valid-card',
          })
        ).status,
      ).toBe(201);

      const run = await json<{ id: string }>(
        await post(routes, '/api/v1/manual-runs', { planId: plan.id, name: 'Wednesday' }),
      );
      expect(
        (
          await post(routes, `/api/v1/manual-runs/${run.id}/results`, {
            caseId: created.id,
            status: 'passed',
            notes: 'one card, one receipt',
            executedBy: 'operator',
          })
        ).status,
      ).toBe(201);
      expect((await routes.request(`/api/v1/manual-runs/${run.id}`)).status).toBe(200);
      expect(
        (
          await routes.request(`/api/v1/manual-runs/${run.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ status: 'completed' }),
          })
        ).status,
      ).toBe(200);

      const traceability = await json<{
        requirements: Array<{
          id: string;
          cases: Array<{ latestResult: string | null; automatedTests: string[] }>;
        }>;
      }>(await routes.request('/api/v1/traceability'));
      const row = traceability.requirements.find((item) => item.id === requirement.id);
      expect(row?.cases[0]?.latestResult).toBe('passed');
      expect(row?.cases[0]?.automatedTests).toEqual(['checkout.spec.ts::valid-card']);

      expect((await routes.request(`/api/v1/cases/${created.id}`)).status).toBe(200);
      expect(
        (await routes.request(`/api/v1/cases/${created.id}`, { method: 'DELETE' })).status,
      ).toBe(204);

      const live = await json<{ cases: Array<{ id: string }> }>(
        await routes.request('/api/v1/cases'),
      );
      expect(live.cases.some((item) => item.id === created.id)).toBe(false);

      const deleted = await json<{
        case: { deletedAt: string | null; version: number };
        history: Array<{ version: number }>;
      }>(await routes.request(`/api/v1/cases/${created.id}`));
      expect(deleted.case.deletedAt).not.toBeNull();
      expect(deleted.case.version).toBe(3);
      expect(deleted.history.map((item) => item.version).sort()).toEqual([1, 2, 3]);
    } finally {
      await close();
    }
  });

  it('refuses a suite and a plan that belong to another workspace', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const [suite] = await db
        .insert(schema.testSuites)
        .values({ workspaceId: 'ws-2', name: 'Foreign suite' })
        .returning();
      const [plan] = await db
        .insert(schema.testPlans)
        .values({ workspaceId: 'ws-2', name: 'Foreign plan' })
        .returning();
      const routes = app(db);
      const caseResponse = await post(routes, '/api/v1/cases', {
        title: 'A case with a foreign suite',
        suiteId: suite?.id,
      });
      expect(caseResponse.status).toBe(404);
      const runResponse = await post(routes, '/api/v1/manual-runs', { planId: plan?.id });
      expect(runResponse.status).toBe(404);
    } finally {
      await close();
    }
  });

  it("keeps one workspace's desk invisible to another", async () => {
    const { db, close } = await migratedDatabase();
    try {
      const created = await json<{ id: string }>(
        await post(app(db), '/api/v1/cases', { title: 'A workspace case' }),
      );
      const other = await json<{ cases: Array<{ id: string }> }>(
        await app(db, 'ws-2').request('/api/v1/cases'),
      );
      expect(other.cases.some((item) => item.id === created.id)).toBe(false);
      expect((await app(db, 'ws-2').request(`/api/v1/cases/${created.id}`)).status).toBe(404);
    } finally {
      await close();
    }
  });

  it('records an exploratory session in the bound workspace', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = app(db);
      const session = await json<{ id: string; charter: string }>(
        await post(routes, '/api/v1/exploratory', {
          charter: 'Break checkout with unusual cards',
          durationMinutes: 45,
        }),
      );
      expect(session.charter).toContain('unusual');
      const list = await json<{ sessions: Array<{ id: string }> }>(
        await routes.request('/api/v1/exploratory'),
      );
      expect(list.sessions.map((item) => item.id)).toContain(session.id);
    } finally {
      await close();
    }
  });

  it('diffs each case version against the one before it, including the soft delete', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = app(db);
      const created = await json<{ id: string }>(
        await post(routes, '/api/v1/cases', {
          title: 'Original title',
          steps: [{ action: 'Open checkout' }],
          priority: 'medium',
        }),
      );
      expect(
        (
          await routes.request(`/api/v1/cases/${created.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ title: 'Renamed title', priority: 'high' }),
          })
        ).status,
      ).toBe(200);
      expect(
        (await routes.request(`/api/v1/cases/${created.id}`, { method: 'DELETE' })).status,
      ).toBe(204);

      const detail = await json<{
        history: Array<{
          version: number;
          diff: Array<{ field: string; before: unknown; after: unknown }>;
        }>;
      }>(await routes.request(`/api/v1/cases/${created.id}`));
      const byVersion = new Map(detail.history.map((entry) => [entry.version, entry.diff]));
      expect(byVersion.get(1)).toEqual([
        { field: 'title', before: null, after: 'Original title' },
        { field: 'steps', before: null, after: [{ action: 'Open checkout' }] },
        { field: 'priority', before: null, after: 'medium' },
        { field: 'type', before: null, after: 'functional' },
        { field: 'status', before: null, after: 'draft' },
        { field: 'tags', before: null, after: [] },
        { field: 'customFields', before: null, after: {} },
      ]);
      const second = byVersion.get(2) ?? [];
      expect(second).toEqual([
        { field: 'title', before: 'Original title', after: 'Renamed title' },
        { field: 'priority', before: 'medium', after: 'high' },
      ]);
      const third = byVersion.get(3) ?? [];
      expect(third).toHaveLength(1);
      expect(third[0]).toMatchObject({ field: 'deletedAt', before: null });
      expect(typeof third[0]?.after).toBe('string');
    } finally {
      await close();
    }
  });

  it('stores custom fields and custom workflow states, and refuses a foreign state', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = app(db);
      const state = await json<{ id: string; name: string }>(
        await post(routes, '/api/v1/case-workflow-states', {
          name: 'in-review',
          label: 'In review',
          position: 2,
        }),
      );
      expect(state.name).toBe('in-review');

      const created = await json<{
        id: string;
        customFields: Record<string, unknown>;
        workflowState: string | null;
      }>(
        await post(routes, '/api/v1/cases', {
          title: 'Case with custom metadata',
          customFields: { component: 'checkout', risk: 'high' },
          workflowState: 'in-review',
        }),
      );
      expect(created.customFields).toEqual({ component: 'checkout', risk: 'high' });
      expect(created.workflowState).toBe('in-review');

      const updated = await json<{ workflowState: string; customFields: Record<string, unknown> }>(
        await routes.request(`/api/v1/cases/${created.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            workflowState: null,
            customFields: { component: 'checkout', risk: 'low' },
          }),
        }),
      );
      expect(updated.workflowState).toBeNull();
      expect(updated.customFields.risk).toBe('low');

      const otherWorkspace = app(db, 'ws-2');
      const refused = await post(otherWorkspace, '/api/v1/cases', {
        title: 'Uses a state from the first workspace',
        workflowState: 'in-review',
      });
      expect(refused.status).toBe(400);
      const otherStates = await json<{ states: Array<{ id: string }> }>(
        await otherWorkspace.request('/api/v1/case-workflow-states'),
      );
      expect(otherStates.states).toEqual([]);
      expect((await otherWorkspace.request(`/api/v1/cases/${created.id}`)).status).toBe(404);
    } finally {
      await close();
    }
  });

  it('stores comments and approvals, audits every action, and isolates the case', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = app(db);
      const created = await json<{ id: string }>(
        await post(routes, '/api/v1/cases', { title: 'Collaborative case' }),
      );

      const comment = await post(routes, `/api/v1/cases/${created.id}/comments`, {
        body: 'Please check the edge case first.',
      });
      expect(comment.status).toBe(201);
      const comments = await json<{
        comments: Array<{ id: string; author: string; body: string }>;
      }>(await routes.request(`/api/v1/cases/${created.id}/comments`));
      expect(comments.comments).toHaveLength(1);
      expect(comments.comments[0]).toMatchObject({
        author: 'user:operator',
        body: 'Please check the edge case first.',
      });

      const requested = await json<{ id: string; status: string }>(
        await post(routes, `/api/v1/cases/${created.id}/approvals`, { note: 'Ready for review' }),
      );
      expect(requested.status).toBe('pending');
      const decided = await routes.request(
        `/api/v1/cases/${created.id}/approvals/${requested.id}/decision`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'approved', note: 'Looks good' }),
        },
      );
      expect(decided.status).toBe(200);
      expect(await json<{ status: string; decidedBy: string }>(decided)).toMatchObject({
        status: 'approved',
        decidedBy: 'user:operator',
      });
      expect(
        (
          await post(routes, `/api/v1/cases/${created.id}/approvals/${requested.id}/decision`, {
            status: 'rejected',
          })
        ).status,
      ).toBe(409);

      const audits = await db
        .select()
        .from(schema.auditEvents)
        .where(
          and(
            eq(schema.auditEvents.workspaceId, 'ws-1'),
            eq(schema.auditEvents.resourceId, created.id),
          ),
        );
      expect(audits.map((row) => row.action).sort()).toEqual([
        'case.approval.decision',
        'case.approval.request',
        'case.comment.create',
      ]);

      const foreign = app(db, 'ws-2');
      expect((await foreign.request(`/api/v1/cases/${created.id}/comments`)).status).toBe(404);
      expect((await foreign.request(`/api/v1/cases/${created.id}/approvals`)).status).toBe(404);
    } finally {
      await close();
    }
  });

  it('refuses a malformed case body instead of creating an empty case', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = app(db);
      const response = await post(routes, '/api/v1/cases', { title: '' });
      expect(response.status).toBe(400);
    } finally {
      await close();
    }
  });
});
