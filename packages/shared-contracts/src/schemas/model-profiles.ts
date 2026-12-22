import { z } from 'zod/v4';

/**
 * Per-workspace model profiles (plan 7.0 Q3 / 8.0 I1).
 *
 * A profile is a named provider/model/endpoint configuration. Creating one leaves it
 * `pending`; an admin approves or rejects it; only an approved profile can be activated,
 * and a workspace has at most one active profile. Editing an approved profile resets it to
 * `pending` so the approved configuration and the saved configuration cannot drift apart.
 */
export const MODEL_PROFILE_PROVIDERS = [
  'kilo',
  'ollama',
  'vllm',
  'openai-compatible',
  'anthropic',
  'google',
] as const;
export type ModelProfileProvider = (typeof MODEL_PROFILE_PROVIDERS)[number];

export const MODEL_PROFILE_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ModelProfileStatus = (typeof MODEL_PROFILE_STATUSES)[number];

const HttpUrl = z
  .string()
  .max(2000)
  .refine((value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }, 'endpoint must be an http or https URL');

const ProfileFields = {
  name: z.string().trim().min(1).max(100),
  provider: z.enum(MODEL_PROFILE_PROVIDERS),
  model: z.string().trim().min(1).max(200),
  endpoint: HttpUrl,
  temperature: z.number().min(0).max(2).nullable(),
  maxTokens: z.number().int().min(1).max(1_000_000).nullable(),
  systemPrompt: z.string().max(20_000).nullable(),
  zeroDataRetention: z.boolean(),
};

export const ModelProfileBodySchema = z.object({
  name: ProfileFields.name,
  provider: ProfileFields.provider.default('ollama'),
  model: ProfileFields.model,
  endpoint: ProfileFields.endpoint,
  temperature: ProfileFields.temperature.optional(),
  maxTokens: ProfileFields.maxTokens.optional(),
  systemPrompt: ProfileFields.systemPrompt.optional(),
  zeroDataRetention: z.boolean().default(false),
});
export type ModelProfileBody = z.infer<typeof ModelProfileBodySchema>;

export const ModelProfilePatchSchema = z
  .object(ProfileFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'a patch must change at least one field');
export type ModelProfilePatch = z.infer<typeof ModelProfilePatchSchema>;

export const ModelProfileDecisionBodySchema = z.object({
  reason: z.string().trim().min(1).max(2000).optional(),
});
export type ModelProfileDecisionBody = z.infer<typeof ModelProfileDecisionBodySchema>;

export const ModelProfileSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  provider: z.enum(MODEL_PROFILE_PROVIDERS),
  model: z.string(),
  endpoint: z.string(),
  temperature: z.number().nullable(),
  maxTokens: z.number().int().nullable(),
  systemPrompt: z.string().nullable(),
  status: z.enum(MODEL_PROFILE_STATUSES),
  active: z.boolean(),
  zeroDataRetention: z.boolean(),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  reviewNote: z.string().nullable(),
  createdBy: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
});
export type ModelProfile = z.infer<typeof ModelProfileSchema>;

export const ModelProfileListSchema = z.object({
  profiles: z.array(ModelProfileSchema),
});

export const ModelProfileActiveSchema = z.object({
  profile: ModelProfileSchema.nullable(),
});
