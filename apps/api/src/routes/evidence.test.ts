import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import * as schema from '@lupin/db';
import { migratedDatabase, type MigratedDb } from '../test-support/migrated-database.js';
import { withErrorBoundary } from '../test-support/error-boundary-app.js';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { createShareLinkRoutes } from './share-links.js';
import { registerVisualReviewRoutes } from './visual-review.js';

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

function visualApp(db: unknown, projectId: string, workspaceId = 'ws-1'): Hono {
  const routes = new Hono();
  registerVisualReviewRoutes(routes, {
    options: { db: db as never, workspaceId },
    viewer: pass,
    operator: pass,
    readJson: readJson as never,
    actorOf: async () => 'user:operator',
    assertProject: async (id) => {
      if (id !== projectId) throw new DomainError(ErrorCode.NOT_FOUND, 'No such project');
      const [row] = await (db as MigratedDb)
        .select({ id: schema.projects.id })
        .from(schema.projects)
        .where(and(eq(schema.projects.workspaceId, workspaceId), eq(schema.projects.id, id)))
        .limit(1);
      if (row === undefined) throw new DomainError(ErrorCode.NOT_FOUND, 'No such project');
    },
  });
  return withErrorBoundary(routes);
}

function shareApp(db: unknown, workspaceId = 'ws-1'): Hono {
  const routes = new Hono();
  createShareLinkRoutes(routes, {
    options: { db: db as never, workspaceId },
    viewer: pass,
    operator: pass,
    readJson: readJson as never,
    actorOf: async () => 'user:operator',
    secret: 'test-share-secret',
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

describe('visual reviews', () => {
  it('records decisions, promotes the approved baseline, audits them and isolates the workspace', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const [project] = await db
        .insert(schema.projects)
        .values({ workspaceId: 'ws-1', name: 'Checkout', slug: 'checkout' })
        .returning();
      if (project === undefined) throw new Error('project seed failed');
      const routes = visualApp(db, project.id);
      const baseline = '00000000-0000-4000-8000-000000000001';
      const actual = '00000000-0000-4000-8000-000000000002';

      const review = await json<{ id: string; status: string; baselineArtifactId: string | null }>(
        await post(routes, `/api/v1/projects/${project.id}/visual-reviews`, {
          branch: 'main',
          testIdentity: 'checkout/visual.spec.ts > cart',
          baselineArtifactId: baseline,
          actualArtifactId: actual,
        }),
      );
      expect(review.status).toBe('pending');
      expect(review.baselineArtifactId).toBe(baseline);

      const approved = await json<{
        review: { status: string; baselineArtifactId: string; reason: string };
        decision: { decision: string; decidedBy: string };
      }>(
        await post(routes, `/api/v1/visual-reviews/${review.id}/decision`, {
          decision: 'approved',
          reason: 'Intentional spacing change',
        }),
      );
      expect(approved.review).toMatchObject({
        status: 'approved',
        baselineArtifactId: actual,
        reason: 'Intentional spacing change',
      });
      expect(approved.decision).toMatchObject({
        decision: 'approved',
        decidedBy: 'user:operator',
      });
      const decisions = await json<{ decisions: Array<{ decision: string }> }>(
        await routes.request(`/api/v1/visual-reviews/${review.id}/decisions`),
      );
      expect(decisions.decisions.map((row) => row.decision)).toEqual(['approved']);
      const auditRows = await db
        .select()
        .from(schema.auditEvents)
        .where(
          and(
            eq(schema.auditEvents.workspaceId, 'ws-1'),
            eq(schema.auditEvents.resourceId, review.id),
          ),
        );
      expect(auditRows.map((row) => row.action).sort()).toEqual([
        'visual-review.approve',
        'visual-review.create',
      ]);

      const foreign = visualApp(db, project.id, 'ws-2');
      expect((await foreign.request(`/api/v1/visual-reviews/${review.id}`)).status).toBe(404);
      expect((await foreign.request(`/api/v1/projects/${project.id}/visual-reviews`)).status).toBe(
        404,
      );
    } finally {
      await close();
    }
  });

  it('validates bodies, filters by branch and approves a review with no baseline', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const [project] = await db
        .insert(schema.projects)
        .values({ workspaceId: 'ws-1', name: 'Visual', slug: 'visual' })
        .returning();
      if (project === undefined) throw new Error('project seed failed');
      const routes = visualApp(db, project.id);
      expect(
        (await post(routes, `/api/v1/projects/${project.id}/visual-reviews`, { branch: 'main' }))
          .status,
      ).toBe(400);
      const main = await json<{ id: string }>(
        await post(routes, `/api/v1/projects/${project.id}/visual-reviews`, {
          branch: 'main',
          testIdentity: 'a.spec.ts',
          title: 'Main',
        }),
      );
      await post(routes, `/api/v1/projects/${project.id}/visual-reviews`, {
        branch: 'dev',
        testIdentity: 'b.spec.ts',
      });
      const filtered = await json<{ reviews: Array<{ id: string }> }>(
        await routes.request(`/api/v1/projects/${project.id}/visual-reviews?branch=main`),
      );
      expect(filtered.reviews.map((row) => row.id)).toEqual([main.id]);
      expect(
        (
          await post(routes, `/api/v1/visual-reviews/${main.id}/decision`, {
            decision: 'approved',
          })
        ).status,
      ).toBe(400);
      const decision = await json<{ review: { status: string; baselineArtifactId: null } }>(
        await post(routes, `/api/v1/visual-reviews/${main.id}/decision`, {
          decision: 'approved',
          reason: 'No baseline yet',
        }),
      );
      expect(decision.review).toMatchObject({ status: 'approved', baselineArtifactId: null });
    } finally {
      await close();
    }
  });
});

describe('share links', () => {
  it('issues a signed link, opens a redacted snapshot, audits access and revokes it', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = shareApp(db);
      const createdResponse = await post(routes, '/api/v1/share-links', {
        resourceType: 'report',
        resourceId: 'project-1',
        expiresInSeconds: 3600,
        redactionProfile: 'standard',
        snapshot: {
          summary: { total: 4, secret: 'do-not-leak', email: 'owner@example.test' },
          owner: 'sam',
        },
      });
      expect(createdResponse.status).toBe(201);
      const created = await json<{ id: string; token: string; path: string; accessCount: number }>(
        createdResponse,
      );
      expect(created.token).toContain('.');
      expect(created.path).toBe(`/share/${created.token}`);
      expect(created.accessCount).toBe(0);

      const opened = await routes.request(`/api/v1/share/${created.token}`);
      expect(opened.status).toBe(200);
      expect(
        await json<{ snapshot: unknown; accessCount: number; resourceType: string }>(opened),
      ).toMatchObject({
        resourceType: 'report',
        accessCount: 1,
        snapshot: { summary: { total: 4 }, owner: 'sam' },
      });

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
        'share-link.create',
        'share-link.open',
      ]);

      expect((await routes.request(`/api/v1/share-links`)).status).toBe(200);
      const revoked = await routes.request(`/api/v1/share-links/${created.id}/revoke`, {
        method: 'POST',
      });
      expect(revoked.status).toBe(200);
      expect((await routes.request(`/api/v1/share/${created.token}`)).status).toBe(404);

      const foreign = shareApp(db, 'ws-2');
      const foreignList = await json<{ shareLinks: Array<{ id: string }> }>(
        await foreign.request('/api/v1/share-links'),
      );
      expect(foreignList.shareLinks).toEqual([]);
    } finally {
      await close();
    }
  });

  it('rejects malformed bodies, an unconfigured signer and a bad token', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = shareApp(db);
      expect((await post(routes, '/api/v1/share-links', { resourceType: 'report' })).status).toBe(
        400,
      );
      expect((await routes.request('/api/v1/share/not-a-token')).status).toBe(404);
      const unsigned = new Hono();
      createShareLinkRoutes(unsigned, {
        options: { db: db as never, workspaceId: 'ws-1' },
        viewer: pass,
        operator: pass,
        readJson: readJson as never,
        actorOf: async () => 'user:operator',
        secret: undefined,
      });
      const unconfigured = withErrorBoundary(unsigned);
      expect(
        (
          await post(unconfigured, '/api/v1/share-links', {
            resourceType: 'report',
            resourceId: 'p1',
            expiresInSeconds: 3600,
          })
        ).status,
      ).toBeGreaterThanOrEqual(400);
      expect((await unconfigured.request('/api/v1/share/anything')).status).toBe(404);
    } finally {
      await close();
    }
  });
});
