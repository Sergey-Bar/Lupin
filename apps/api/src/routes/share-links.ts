import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { shareLinks } from '@lupin/db';
import { z } from 'zod/v4';

import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { audit } from '../services/access-service.js';
import {
  createShareToken,
  redactShareSnapshot,
  shareTokenHash,
  verifyShareToken,
  type ShareRedactionProfile,
} from '../services/share-link-service.js';

export interface ShareLinkRouteOptions {
  options: {
    db: import('../services/project-registry-service.js').ProjectRegistryServiceOptions['db'];
    workspaceId: string;
  };
  viewer: MiddlewareHandler;
  operator: MiddlewareHandler;
  readJson: (context: Context) => Promise<unknown>;
  actorOf: (context: Context) => Promise<string>;
  secret: string | undefined;
}

const CreateShareLinkBodySchema = z.object({
  resourceType: z.enum(['dashboard', 'report']),
  resourceId: z.string().min(1).max(500),
  expiresInSeconds: z.number().int().min(60).max(2_592_000),
  redactionProfile: z.enum(['standard', 'strict', 'none']).default('standard'),
  snapshot: z.record(z.string(), z.unknown()).default({}),
});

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

function viewOf(row: typeof shareLinks.$inferSelect) {
  return {
    id: row.id,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    redactionProfile: row.redactionProfile,
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    lastAccessedAt: row.lastAccessedAt?.toISOString() ?? null,
    accessCount: row.accessCount,
  };
}

async function linkOf(
  db: ShareLinkRouteOptions['options']['db'],
  workspaceId: string,
  id: string,
): Promise<typeof shareLinks.$inferSelect> {
  const [row] = await db
    .select()
    .from(shareLinks)
    .where(and(eq(shareLinks.workspaceId, workspaceId), eq(shareLinks.id, id)))
    .limit(1);
  if (row === undefined) notFound('No such share link');
  return row;
}

export function createShareLinkRoutes(app: Hono, route: ShareLinkRouteOptions): void {
  const { db, workspaceId } = route.options;

  app.get('/api/v1/share-links', route.viewer, async (context) => {
    const rows = await db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.workspaceId, workspaceId))
      .orderBy(desc(shareLinks.createdAt));
    return context.json({ shareLinks: rows.map(viewOf) });
  });

  app.post('/api/v1/share-links', route.operator, async (context) => {
    if (route.secret === undefined || route.secret === '') {
      throw new DomainError(ErrorCode.NOT_CONFIGURED, 'Share links need a signing secret');
    }
    const body = bodyOf(
      CreateShareLinkBodySchema,
      await route.readJson(context),
      'A share link needs a resource, expiry and redaction profile',
    );
    const actor = await route.actorOf(context);
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + body.expiresInSeconds * 1000);
    const token = createShareToken(route.secret, {
      v: 1,
      id,
      exp: Math.floor(expiresAt.getTime() / 1000),
    });
    const [row] = await db
      .insert(shareLinks)
      .values({
        id,
        workspaceId,
        resourceType: body.resourceType,
        resourceId: body.resourceId,
        redactionProfile: body.redactionProfile,
        snapshot: body.snapshot,
        tokenHash: shareTokenHash(token),
        expiresAt,
        createdBy: actor,
      })
      .returning();
    if (row === undefined) throw new Error('the share link insert returned no row');
    await audit(
      { db, workspaceId },
      {
        actor,
        action: 'share-link.create',
        resourceType: 'share_link',
        resourceId: row.id,
        details: { ...viewOf(row), token: '[redacted]' },
      },
    );
    return context.json({ ...viewOf(row), token, path: `/share/${token}` }, 201);
  });

  app.post('/api/v1/share-links/:id/revoke', route.operator, async (context) => {
    const existing = await linkOf(db, workspaceId, context.req.param('id'));
    const actor = await route.actorOf(context);
    const [row] = await db
      .update(shareLinks)
      .set({ revokedAt: new Date() })
      .where(and(eq(shareLinks.workspaceId, workspaceId), eq(shareLinks.id, existing.id)))
      .returning();
    if (row === undefined) throw new Error('the share link revoke returned no row');
    await audit(
      { db, workspaceId },
      {
        actor,
        action: 'share-link.revoke',
        resourceType: 'share_link',
        resourceId: row.id,
      },
    );
    return context.json(viewOf(row));
  });

  app.get('/api/v1/share/:token', async (context) => {
    if (route.secret === undefined || route.secret === '') {
      notFound('No such share link');
    }
    const token = context.req.param('token');
    const verified = verifyShareToken(route.secret, token);
    if (!verified.ok) notFound('No such share link');
    const [row] = await db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.id, verified.payload.id))
      .limit(1);
    if (row === undefined || row.revokedAt !== null || row.expiresAt <= new Date()) {
      notFound('No such share link');
    }
    const now = new Date();
    const [updated] = await db
      .update(shareLinks)
      .set({ accessCount: row.accessCount + 1, lastAccessedAt: now })
      .where(eq(shareLinks.id, row.id))
      .returning();
    await audit(
      { db, workspaceId: row.workspaceId },
      {
        actor: 'share-link',
        action: 'share-link.open',
        resourceType: 'share_link',
        resourceId: row.id,
        details: { resourceType: row.resourceType, resourceId: row.resourceId },
      },
    );
    return context.json({
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      redactionProfile: row.redactionProfile,
      snapshot: redactShareSnapshot(row.snapshot, row.redactionProfile as ShareRedactionProfile),
      expiresAt: row.expiresAt.toISOString(),
      accessedAt: now.toISOString(),
      accessCount: updated?.accessCount ?? row.accessCount + 1,
    });
  });
}
