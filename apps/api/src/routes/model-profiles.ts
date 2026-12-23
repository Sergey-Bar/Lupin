import type { Context, Hono, MiddlewareHandler } from 'hono';
import {
  ModelProfileBodySchema,
  ModelProfileDecisionBodySchema,
  ModelProfilePatchSchema,
} from '@lupin/shared-contracts';
import { z } from 'zod/v4';

import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { audit } from '../services/access-service.js';
import {
  activateModelProfile,
  activeModelProfile,
  approveModelProfile,
  createModelProfile,
  deleteModelProfile,
  getModelProfile,
  listModelProfiles,
  rejectModelProfile,
  updateModelProfile,
} from '../services/model-profile-service.js';
import type { ProjectRegistryServiceOptions } from '../services/project-registry-service.js';

export interface ModelProfileRouteOptions {
  options: Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>;
  viewer: MiddlewareHandler;
  operator: MiddlewareHandler;
  admin: MiddlewareHandler;
  readJson: (context: Context) => Promise<unknown>;
  actorOf: (context: Context) => Promise<string>;
}

const RejectBodySchema = z.object({
  reason: z.string().trim().min(1).max(2000),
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

export function registerModelProfileRoutes(app: Hono, route: ModelProfileRouteOptions): void {
  const { db, workspaceId } = route.options;

  app.get('/api/v1/ai/model-profiles', route.viewer, async (context) =>
    context.json({ profiles: await listModelProfiles(route.options) }),
  );

  app.get('/api/v1/ai/model-profiles/active', route.viewer, async (context) =>
    context.json({ profile: await activeModelProfile(db, workspaceId) }),
  );

  app.post('/api/v1/ai/model-profiles', route.operator, async (context) => {
    const body = bodyOf(
      ModelProfileBodySchema,
      await route.readJson(context),
      'A model profile needs a name, provider, model and http(s) endpoint',
    );
    const actor = await route.actorOf(context);
    const profile = await createModelProfile(route.options, body, actor);
    await audit(route.options, {
      actor,
      action: 'model-profile.create',
      resourceType: 'model_profile',
      resourceId: profile.id,
      details: {
        name: profile.name,
        provider: profile.provider,
        model: profile.model,
        endpoint: profile.endpoint,
        zeroDataRetention: profile.zeroDataRetention,
      },
    });
    return context.json(profile, 201);
  });

  app.get('/api/v1/ai/model-profiles/:id', route.viewer, async (context) =>
    context.json(await getModelProfile(route.options, context.req.param('id'))),
  );

  app.patch('/api/v1/ai/model-profiles/:id', route.operator, async (context) => {
    const patch = bodyOf(
      ModelProfilePatchSchema,
      await route.readJson(context),
      'A model profile patch must change at least one valid field',
    );
    const actor = await route.actorOf(context);
    const profile = await updateModelProfile(route.options, context.req.param('id'), patch, actor);
    await audit(route.options, {
      actor,
      action: 'model-profile.update',
      resourceType: 'model_profile',
      resourceId: profile.id,
      details: { fields: Object.keys(patch).sort() },
    });
    return context.json(profile);
  });

  app.delete('/api/v1/ai/model-profiles/:id', route.admin, async (context) => {
    const actor = await route.actorOf(context);
    const id = context.req.param('id');
    await deleteModelProfile(route.options, id);
    await audit(route.options, {
      actor,
      action: 'model-profile.delete',
      resourceType: 'model_profile',
      resourceId: id,
    });
    return context.body(null, 204);
  });

  app.post('/api/v1/ai/model-profiles/:id/approve', route.admin, async (context) => {
    const parsed = ModelProfileDecisionBodySchema.safeParse((await route.readJson(context)) ?? {});
    if (!parsed.success) {
      throw new DomainError(ErrorCode.INVALID_REQUEST_BODY, 'Invalid approval body', {
        details: { issues: parsed.error.issues },
      });
    }
    const actor = await route.actorOf(context);
    const profile = await approveModelProfile(
      route.options,
      context.req.param('id'),
      actor,
      parsed.data.reason,
    );
    await audit(route.options, {
      actor,
      action: 'model-profile.approve',
      resourceType: 'model_profile',
      resourceId: profile.id,
      details: { note: parsed.data.reason ?? null },
    });
    return context.json(profile);
  });

  app.post('/api/v1/ai/model-profiles/:id/reject', route.admin, async (context) => {
    const body = bodyOf(
      RejectBodySchema,
      await route.readJson(context),
      'Rejecting a model profile needs a reason',
    );
    const actor = await route.actorOf(context);
    const profile = await rejectModelProfile(
      route.options,
      context.req.param('id'),
      actor,
      body.reason,
    );
    await audit(route.options, {
      actor,
      action: 'model-profile.reject',
      resourceType: 'model_profile',
      resourceId: profile.id,
      details: { reason: body.reason },
    });
    return context.json(profile);
  });

  app.post('/api/v1/ai/model-profiles/:id/activate', route.admin, async (context) => {
    const actor = await route.actorOf(context);
    const profile = await activateModelProfile(route.options, context.req.param('id'), actor);
    await audit(route.options, {
      actor,
      action: 'model-profile.activate',
      resourceType: 'model_profile',
      resourceId: profile.id,
      details: {
        name: profile.name,
        provider: profile.provider,
        model: profile.model,
        zeroDataRetention: profile.zeroDataRetention,
      },
    });
    return context.json(profile);
  });
}
