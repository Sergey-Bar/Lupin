import { describe, expect, it } from 'vitest';
import {
  MODEL_PROFILE_PROVIDERS,
  MODEL_PROFILE_STATUSES,
  ModelProfileBodySchema,
  ModelProfileDecisionBodySchema,
  ModelProfilePatchSchema,
  ModelProfileSchema,
} from './model-profiles.js';

const body = {
  name: 'Local coding',
  provider: 'ollama' as const,
  model: 'qwen2.5-coder:7b',
  endpoint: 'http://localhost:11434',
  temperature: 0.2,
  maxTokens: 8192,
  systemPrompt: 'Answer with tests only.',
};

describe('model profile contracts', () => {
  it('accepts a valid create body and applies the safe defaults', () => {
    expect(MODEL_PROFILE_PROVIDERS).toEqual([
      'kilo',
      'ollama',
      'vllm',
      'openai-compatible',
      'anthropic',
      'google',
    ]);
    expect(MODEL_PROFILE_STATUSES).toEqual(['pending', 'approved', 'rejected']);
    const parsed = ModelProfileBodySchema.parse(body);
    expect(parsed).toMatchObject(body);
    const minimal = ModelProfileBodySchema.parse({
      name: 'Default',
      model: 'llama3.1',
      endpoint: 'http://localhost:11434',
    });
    expect(minimal.provider).toBe('ollama');
    expect(minimal.zeroDataRetention).toBe(false);
    expect(
      ModelProfileBodySchema.parse({ ...body, zeroDataRetention: true }).zeroDataRetention,
    ).toBe(true);
  });

  it('refuses an endpoint that is not http or https, and a blank name', () => {
    expect(
      ModelProfileBodySchema.safeParse({ ...body, endpoint: 'file:///etc/passwd' }).success,
    ).toBe(false);
    expect(ModelProfileBodySchema.safeParse({ ...body, endpoint: 'not-a-url' }).success).toBe(
      false,
    );
    expect(ModelProfileBodySchema.safeParse({ ...body, name: '  ' }).success).toBe(false);
    expect(ModelProfileBodySchema.safeParse({ ...body, provider: 'openai' }).success).toBe(false);
    expect(ModelProfileBodySchema.safeParse({ ...body, temperature: 3 }).success).toBe(false);
    expect(ModelProfileBodySchema.safeParse({ ...body, maxTokens: 0 }).success).toBe(false);
  });

  it('patches only the fields it names and refuses an empty patch', () => {
    expect(ModelProfilePatchSchema.parse({ name: 'Renamed' })).toEqual({ name: 'Renamed' });
    expect(ModelProfilePatchSchema.safeParse({}).success).toBe(false);
  });

  it('accepts an optional note on approval and requires a reason for rejection at the route', () => {
    expect(ModelProfileDecisionBodySchema.parse({})).toEqual({});
    expect(ModelProfileDecisionBodySchema.parse({ reason: 'Reviewed' })).toEqual({
      reason: 'Reviewed',
    });
    expect(ModelProfileDecisionBodySchema.safeParse({ reason: '' }).success).toBe(false);
  });

  it('validates a stored profile view with its approval and activation state', () => {
    const view = ModelProfileSchema.parse({
      id: '00000000-0000-4000-8000-000000000001',
      workspaceId: 'ws-1',
      name: body.name,
      provider: body.provider,
      model: body.model,
      endpoint: body.endpoint,
      temperature: body.temperature,
      maxTokens: body.maxTokens,
      systemPrompt: body.systemPrompt,
      status: 'approved',
      active: true,
      zeroDataRetention: true,
      approvedBy: 'user:admin',
      approvedAt: '2026-12-21T00:00:00.000Z',
      reviewNote: 'Reviewed',
      createdBy: 'user:operator',
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
      updatedBy: 'user:admin',
    });
    expect(view.status).toBe('approved');
    expect(view.active).toBe(true);
  });
});
