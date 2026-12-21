import { and, desc, eq } from 'drizzle-orm';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { visualReviewDecisions, visualReviews } from '@lupin/db';
import { z } from 'zod/v4';

import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { audit } from '../services/access-service.js';
import type { ProjectRegistryServiceOptions } from '../services/project-registry-service.js';

export interface VisualReviewRouteOptions {
  options: Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>;
  viewer: MiddlewareHandler;
  operator: MiddlewareHandler;
  readJson: (context: Context) => Promise<unknown>;
  actorOf: (context: Context) => Promise<string>;
  assertProject: (projectId: string) => Promise<void>;
}

const ArtifactId = z.string().uuid().nullable().optional();

const CreateVisualReviewBodySchema = z.object({
  branch: z.string().min(1).max(200),
  testIdentity: z.string().min(1).max(500),
  title: z.string().min(1).max(300).nullable().optional(),
  baselineArtifactId: ArtifactId,
  actualArtifactId: ArtifactId,
  diffArtifactId: ArtifactId,
});

const VisualReviewDecisionBodySchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().min(1).max(2000),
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

async function reviewOf(
  db: VisualReviewRouteOptions['options']['db'],
  workspaceId: string,
  id: string,
): Promise<typeof visualReviews.$inferSelect> {
  const [row] = await db
    .select()
    .from(visualReviews)
    .where(and(eq(visualReviews.workspaceId, workspaceId), eq(visualReviews.id, id)))
    .limit(1);
  if (row === undefined) notFound('No such visual review');
  return row;
}

export function registerVisualReviewRoutes(app: Hono, route: VisualReviewRouteOptions): void {
  const { db, workspaceId } = route.options;

  app.get('/api/v1/projects/:id/visual-reviews', route.viewer, async (context) => {
    const projectId = context.req.param('id');
    await route.assertProject(projectId);
    const branch = context.req.query('branch');
    const filters = [
      eq(visualReviews.workspaceId, workspaceId),
      eq(visualReviews.projectId, projectId),
      ...(branch === undefined || branch === '' ? [] : [eq(visualReviews.branch, branch)]),
    ];
    const reviews = await db
      .select()
      .from(visualReviews)
      .where(and(...filters))
      .orderBy(desc(visualReviews.createdAt));
    return context.json({ reviews });
  });

  app.post('/api/v1/projects/:id/visual-reviews', route.operator, async (context) => {
    const projectId = context.req.param('id');
    await route.assertProject(projectId);
    const body = bodyOf(
      CreateVisualReviewBodySchema,
      await route.readJson(context),
      'A visual review needs a branch and a test identity',
    );
    const actor = await route.actorOf(context);
    const [row] = await db
      .insert(visualReviews)
      .values({
        workspaceId,
        projectId,
        branch: body.branch,
        testIdentity: body.testIdentity,
        title: body.title ?? null,
        baselineArtifactId: body.baselineArtifactId ?? null,
        actualArtifactId: body.actualArtifactId ?? null,
        diffArtifactId: body.diffArtifactId ?? null,
        createdBy: actor,
      })
      .returning();
    if (row === undefined) throw new Error('the visual review insert returned no row');
    await audit(
      { db, workspaceId },
      {
        actor,
        action: 'visual-review.create',
        resourceType: 'visual_review',
        resourceId: row.id,
        details: { projectId, branch: row.branch, testIdentity: row.testIdentity },
      },
    );
    return context.json(row, 201);
  });

  app.get('/api/v1/visual-reviews/:id', route.viewer, async (context) => {
    return context.json(await reviewOf(db, workspaceId, context.req.param('id')));
  });

  app.get('/api/v1/visual-reviews/:id/decisions', route.viewer, async (context) => {
    const review = await reviewOf(db, workspaceId, context.req.param('id'));
    const decisions = await db
      .select()
      .from(visualReviewDecisions)
      .where(
        and(
          eq(visualReviewDecisions.workspaceId, workspaceId),
          eq(visualReviewDecisions.reviewId, review.id),
        ),
      )
      .orderBy(desc(visualReviewDecisions.decidedAt));
    return context.json({ decisions });
  });

  app.post('/api/v1/visual-reviews/:id/decision', route.operator, async (context) => {
    const review = await reviewOf(db, workspaceId, context.req.param('id'));
    const body = bodyOf(
      VisualReviewDecisionBodySchema,
      await route.readJson(context),
      'A visual review decision is approved or rejected with a reason',
    );
    const actor = await route.actorOf(context);
    const now = new Date();
    const [updated] = await db
      .update(visualReviews)
      .set({
        status: body.decision,
        reason: body.reason,
        decidedBy: actor,
        decidedAt: now,
        baselineArtifactId:
          body.decision === 'approved'
            ? (review.actualArtifactId ?? review.baselineArtifactId)
            : review.baselineArtifactId,
      })
      .where(and(eq(visualReviews.workspaceId, workspaceId), eq(visualReviews.id, review.id)))
      .returning();
    if (updated === undefined) throw new Error('the visual review update returned no row');
    const [decision] = await db
      .insert(visualReviewDecisions)
      .values({
        workspaceId,
        reviewId: review.id,
        decision: body.decision,
        reason: body.reason,
        decidedBy: actor,
        decidedAt: now,
      })
      .returning();
    await audit(
      { db, workspaceId },
      {
        actor,
        action: body.decision === 'approved' ? 'visual-review.approve' : 'visual-review.reject',
        resourceType: 'visual_review',
        resourceId: review.id,
        details: {
          projectId: review.projectId,
          reason: body.reason,
          baselineArtifactId: updated.baselineArtifactId,
        },
      },
    );
    return context.json({ review: updated, decision: decision ?? null });
  });
}
