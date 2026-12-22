import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { describe, expect, it } from 'vitest';

import * as schema from '@lupin/db';
import { migratedDatabase } from '../test-support/migrated-database.js';
import { withErrorBoundary } from '../test-support/error-boundary-app.js';
import { activeModelProfile } from '../services/model-profile-service.js';
import { registerModelProfileRoutes } from './model-profiles.js';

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

function profileApp(db: unknown, workspaceId = 'ws-1', actor = 'user:operator'): Hono {
  const routes = new Hono();
  registerModelProfileRoutes(routes, {
    options: { db: db as never, workspaceId },
    viewer: pass,
    operator: pass,
    admin: pass,
    readJson: readJson as never,
    actorOf: async () => actor,
  });
  return withErrorBoundary(routes);
}

const body = {
  name: 'Local coding',
  provider: 'ollama',
  model: 'qwen2.5-coder:7b',
  endpoint: 'http://localhost:11434',
  temperature: 0.2,
  maxTokens: 8192,
  systemPrompt: 'Answer with tests only.',
};

function post(routes: Hono, path: string, value: unknown = {}) {
  return routes.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  });
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe('model profiles', () => {
  it('creates pending profiles, refuses activation before approval, approves, activates and audits each step', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = profileApp(db);
      const createdResponse = await post(routes, '/api/v1/ai/model-profiles', body);
      expect(createdResponse.status).toBe(201);
      const created = await json<{
        id: string;
        status: string;
        active: boolean;
        createdBy: string;
        approvedBy: string | null;
      }>(createdResponse);
      expect(created).toMatchObject({
        status: 'pending',
        active: false,
        createdBy: 'user:operator',
        approvedBy: null,
      });

      const refused = await post(routes, `/api/v1/ai/model-profiles/${created.id}/activate`);
      expect(refused.status).toBe(409);
      expect(await json<{ error: { code: string } }>(refused)).toMatchObject({
        error: { code: 'CONFLICT' },
      });

      const approved = await json<{ status: string; approvedBy: string; reviewNote: string }>(
        await post(routes, `/api/v1/ai/model-profiles/${created.id}/approve`, {
          reason: 'Reviewed by admin',
        }),
      );
      expect(approved).toMatchObject({
        status: 'approved',
        approvedBy: 'user:operator',
        reviewNote: 'Reviewed by admin',
      });

      const active = await json<{
        active: boolean;
        id: string;
        zeroDataRetention: boolean;
      }>(await post(routes, `/api/v1/ai/model-profiles/${created.id}/activate`));
      expect(active).toMatchObject({
        id: created.id,
        active: true,
        zeroDataRetention: false,
      });

      const reader = await activeModelProfile(db as never, 'ws-1');
      expect(reader).toMatchObject({
        id: created.id,
        provider: 'ollama',
        model: 'qwen2.5-coder:7b',
        endpoint: 'http://localhost:11434',
      });
      expect(await activeModelProfile(db as never, 'ws-2')).toBeNull();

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
        'model-profile.activate',
        'model-profile.approve',
        'model-profile.create',
      ]);
    } finally {
      await close();
    }
  });

  it('records a zero-data-retention approval and activation in the audit trail', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = profileApp(db);
      const created = await json<{ id: string; zeroDataRetention: boolean }>(
        await post(routes, '/api/v1/ai/model-profiles', { ...body, zeroDataRetention: true }),
      );
      expect(created.zeroDataRetention).toBe(true);
      await post(routes, `/api/v1/ai/model-profiles/${created.id}/approve`);
      const active = await json<{ zeroDataRetention: boolean }>(
        await post(routes, `/api/v1/ai/model-profiles/${created.id}/activate`),
      );
      expect(active.zeroDataRetention).toBe(true);
      const audits = await db
        .select()
        .from(schema.auditEvents)
        .where(
          and(
            eq(schema.auditEvents.workspaceId, 'ws-1'),
            eq(schema.auditEvents.resourceId, created.id),
            eq(schema.auditEvents.action, 'model-profile.activate'),
          ),
        );
      expect(audits[0]?.details).toMatchObject({ zeroDataRetention: true });
    } finally {
      await close();
    }
  });

  it('keeps one active profile per workspace and deactivates the previous one', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = profileApp(db);
      const first = await json<{ id: string }>(
        await post(routes, '/api/v1/ai/model-profiles', body),
      );
      const second = await json<{ id: string }>(
        await post(routes, '/api/v1/ai/model-profiles', {
          ...body,
          name: 'Cloud gateway',
          provider: 'kilo',
          endpoint: 'https://kilo.test',
          model: 'kilo-coder',
        }),
      );
      await post(routes, `/api/v1/ai/model-profiles/${first.id}/approve`);
      await post(routes, `/api/v1/ai/model-profiles/${second.id}/approve`);
      await post(routes, `/api/v1/ai/model-profiles/${first.id}/activate`);
      await post(routes, `/api/v1/ai/model-profiles/${second.id}/activate`);
      const list = await json<{ profiles: Array<{ id: string; active: boolean; status: string }> }>(
        await routes.request('/api/v1/ai/model-profiles'),
      );
      expect(
        list.profiles.filter((profile) => profile.active).map((profile) => profile.id),
      ).toEqual([second.id]);
      const current = await json<{ profile: { id: string } | null }>(
        await routes.request('/api/v1/ai/model-profiles/active'),
      );
      expect(current.profile?.id).toBe(second.id);
      expect((await activeModelProfile(db as never, 'ws-1'))?.id).toBe(second.id);
    } finally {
      await close();
    }
  });

  it('rejects a profile, requires a reason and keeps it unselectable', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = profileApp(db);
      const created = await json<{ id: string }>(
        await post(routes, '/api/v1/ai/model-profiles', body),
      );
      expect(
        (await post(routes, `/api/v1/ai/model-profiles/${created.id}/reject`, {})).status,
      ).toBe(400);
      expect(
        (
          await post(routes, `/api/v1/ai/model-profiles/${created.id}/approve`, {
            reason: '',
          })
        ).status,
      ).toBe(400);
      const rejected = await json<{ status: string; active: boolean; reviewNote: string }>(
        await post(routes, `/api/v1/ai/model-profiles/${created.id}/reject`, {
          reason: 'Endpoint is not reachable',
        }),
      );
      expect(rejected).toMatchObject({
        status: 'rejected',
        active: false,
        reviewNote: 'Endpoint is not reachable',
      });
      expect((await post(routes, `/api/v1/ai/model-profiles/${created.id}/activate`)).status).toBe(
        409,
      );
    } finally {
      await close();
    }
  });

  it('resets approval and activation when an approved profile is edited', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = profileApp(db);
      const created = await json<{ id: string }>(
        await post(routes, '/api/v1/ai/model-profiles', body),
      );
      await post(routes, `/api/v1/ai/model-profiles/${created.id}/approve`);
      await post(routes, `/api/v1/ai/model-profiles/${created.id}/activate`);
      const updated = await json<{
        status: string;
        active: boolean;
        model: string;
        approvedBy: string | null;
        approvedAt: string | null;
      }>(
        await routes.request(`/api/v1/ai/model-profiles/${created.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'qwen2.5-coder:14b' }),
        }),
      );
      expect(updated).toMatchObject({
        status: 'pending',
        active: false,
        model: 'qwen2.5-coder:14b',
        approvedBy: null,
        approvedAt: null,
      });
      expect(await activeModelProfile(db as never, 'ws-1')).toBeNull();
    } finally {
      await close();
    }
  });

  it('refuses duplicate names per workspace and invalid bodies, and keeps cross-workspace profiles invisible', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = profileApp(db);
      const created = await json<{ id: string }>(
        await post(routes, '/api/v1/ai/model-profiles', body),
      );
      expect((await post(routes, '/api/v1/ai/model-profiles', body)).status).toBe(409);
      expect(
        (
          await post(routes, '/api/v1/ai/model-profiles', {
            ...body,
            name: 'Other',
            endpoint: 'file:///etc/passwd',
          })
        ).status,
      ).toBe(400);
      expect((await routes.request('/api/v1/ai/model-profiles/nope')).status).toBe(404);

      const foreign = profileApp(db, 'ws-2');
      const foreignList = await json<{ profiles: unknown[] }>(
        await foreign.request('/api/v1/ai/model-profiles'),
      );
      expect(foreignList.profiles).toEqual([]);
      expect((await foreign.request(`/api/v1/ai/model-profiles/${created.id}`)).status).toBe(404);
      expect(
        (
          await foreign.request(`/api/v1/ai/model-profiles/${created.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: 'Taken' }),
          })
        ).status,
      ).toBe(404);
      expect((await post(foreign, `/api/v1/ai/model-profiles/${created.id}/approve`)).status).toBe(
        404,
      );
      expect((await post(foreign, `/api/v1/ai/model-profiles/${created.id}/activate`)).status).toBe(
        404,
      );
      expect(
        (await foreign.request(`/api/v1/ai/model-profiles/${created.id}`, { method: 'DELETE' }))
          .status,
      ).toBe(404);

      const sameNameOtherWorkspace = await post(foreign, '/api/v1/ai/model-profiles', body);
      expect(sameNameOtherWorkspace.status).toBe(201);
    } finally {
      await close();
    }
  });

  it('refuses an empty patch and a rename onto another profile name in the workspace', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = profileApp(db);
      const first = await json<{ id: string }>(
        await post(routes, '/api/v1/ai/model-profiles', body),
      );
      const second = await json<{ id: string }>(
        await post(routes, '/api/v1/ai/model-profiles', { ...body, name: 'Second' }),
      );
      expect(
        (
          await routes.request(`/api/v1/ai/model-profiles/${first.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await routes.request(`/api/v1/ai/model-profiles/${second.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: body.name }),
          })
        ).status,
      ).toBe(409);
    } finally {
      await close();
    }
  });

  it('deletes a profile and its active reader stops returning it', async () => {
    const { db, close } = await migratedDatabase();
    try {
      const routes = profileApp(db);
      const created = await json<{ id: string }>(
        await post(routes, '/api/v1/ai/model-profiles', body),
      );
      await post(routes, `/api/v1/ai/model-profiles/${created.id}/approve`);
      await post(routes, `/api/v1/ai/model-profiles/${created.id}/activate`);
      expect(
        (await routes.request(`/api/v1/ai/model-profiles/${created.id}`, { method: 'DELETE' }))
          .status,
      ).toBe(204);
      expect((await routes.request(`/api/v1/ai/model-profiles/${created.id}`)).status).toBe(404);
      expect(await activeModelProfile(db as never, 'ws-1')).toBeNull();
    } finally {
      await close();
    }
  });
});
