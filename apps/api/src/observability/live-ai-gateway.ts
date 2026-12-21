import type { AiGateway, CompletionInput } from '@lupin/automation';
import type { SettingsService } from '../services/settings-service.js';
import { aiEnvironment } from '../services/settings-testers.js';
import {
  aiGatewayOrUnconfigured,
  resolveAiGateway,
  type AiProviderName,
  type GatewayEnvironment,
  type GatewayResolution,
} from './ai-gateway.js';

/**
 * The model provider, decided **per call** from the settings in effect.
 *
 * `resolveAiGateway` used to run once at startup, so a provider saved from the interface did
 * nothing until the API restarted. This keeps the same decision and the same port: each call
 * reads the three AI settings (environment first, then the saved value), and builds a gateway
 * only when that configuration changed since the last call. `decorate` wraps each built
 * gateway with the provider it resolved to, so instrumentation still records the right name.
 *
 * **The chosen model is listed first.** Narration, briefings and test proposals each take the
 * first model the provider lists, so the saved `ai.model` (or `LUPIN_AI_MODEL`) is moved to the
 * front, and every caller uses it without being told about it. A model the provider no longer
 * offers is ignored rather than invented, and choosing one does not rebuild the provider.
 */
export interface LiveAiGateway {
  gateway: AiGateway;
  /** The provider in effect now, or `null` when none is configured. */
  provider(): Promise<AiProviderName | null>;
}

export interface ActiveAiProfile {
  provider: AiProviderName;
  model: string;
  endpoint: string;
  temperature: number | null;
  maxTokens: number | null;
  systemPrompt: string | null;
}

export interface LiveAiGatewayOptions {
  build?: (env: Parameters<typeof resolveAiGateway>[0]) => GatewayResolution;
  decorate?: (gateway: AiGateway, provider: AiProviderName) => AiGateway;
  /**
   * The approved active workspace profile, when one exists. One reader
   * (`activeModelProfile`) supplies both the gateway and the settings screen; when it
   * returns a profile, that profile's provider, endpoint, model and sampling bounds win
   * over the installation settings, and the profile is folded into the rebuild key.
   */
  activeProfile?: () => Promise<ActiveAiProfile | null>;
}

const AI_KEYS = ['ai.gatewayUrl', 'ai.apiKey', 'ai.ollamaBaseUrl'] as const;

function environmentForProfile(
  env: Parameters<typeof resolveAiGateway>[0],
  profile: ActiveAiProfile,
): GatewayEnvironment {
  const cloudKey = env?.KILO_API_KEY;
  switch (profile.provider) {
    case 'kilo':
      return { KILO_GATEWAY_URL: profile.endpoint, KILO_API_KEY: cloudKey };
    case 'openai-compatible':
      return { OPENAI_BASE_URL: profile.endpoint, OPENAI_API_KEY: cloudKey ?? env?.OPENAI_API_KEY };
    case 'vllm':
      return { VLLM_BASE_URL: profile.endpoint };
    case 'anthropic':
      return {
        ANTHROPIC_BASE_URL: profile.endpoint,
        ANTHROPIC_API_KEY: cloudKey ?? env?.ANTHROPIC_API_KEY,
      };
    case 'google':
      return {
        GEMINI_BASE_URL: profile.endpoint,
        GEMINI_API_KEY: cloudKey ?? env?.GEMINI_API_KEY,
      };
    case 'ollama':
      return { OLLAMA_BASE_URL: profile.endpoint };
  }
}

function profileKey(profile: ActiveAiProfile | null): string {
  if (profile === null) return 'none';
  return JSON.stringify([
    profile.provider,
    profile.model,
    profile.endpoint,
    profile.temperature,
    profile.maxTokens,
    profile.systemPrompt,
  ]);
}

/** The provider's models, with `chosen` first when the provider offers it. */
export function chosenFirst<T extends { id: string }>(
  models: readonly T[],
  chosen: string | null,
): T[] {
  const index = chosen === null ? -1 : models.findIndex((model) => model.id === chosen);
  if (index <= 0) return [...models];
  return [models[index] as T, ...models.slice(0, index), ...models.slice(index + 1)];
}

export function createLiveAiGateway(
  settings: Pick<SettingsService, 'resolve'>,
  options: LiveAiGatewayOptions = {},
): LiveAiGateway {
  const build = options.build ?? resolveAiGateway;
  let current: {
    fingerprint: string;
    resolution: GatewayResolution;
    gateway: AiGateway;
    profile: ActiveAiProfile | null;
  } | null = null;

  async function resolved() {
    const values: Record<string, Awaited<ReturnType<SettingsService['resolve']>>> = {};
    for (const key of AI_KEYS) values[key] = await settings.resolve(key);
    const env = aiEnvironment(values);
    const profile = options.activeProfile === undefined ? null : await options.activeProfile();
    const effective = profile === null ? env : environmentForProfile(env, profile);
    const fingerprint = JSON.stringify({ env: effective, profile: profileKey(profile) });
    if (current?.fingerprint !== fingerprint) {
      const resolution = build(effective);
      const base = aiGatewayOrUnconfigured(resolution);
      const gateway =
        resolution.kind === 'none' || options.decorate === undefined
          ? base
          : options.decorate(base, resolution.kind);
      current = { fingerprint, resolution, gateway, profile };
    }
    return current;
  }

  const gateway: AiGateway = {
    listModels: async (signal) => {
      const resolvedGateway = await resolved();
      const models = await resolvedGateway.gateway.listModels(signal);
      const chosenSetting = await settings.resolve('ai.model');
      const chosen =
        resolvedGateway.profile?.model ??
        (typeof chosenSetting === 'string' && chosenSetting !== '' ? chosenSetting : null);
      return chosenFirst(models, chosen);
    },
    streamCompletion: (input: CompletionInput) => ({
      async *[Symbol.asyncIterator]() {
        const resolvedGateway = await resolved();
        const profile = resolvedGateway.profile;
        const effective: CompletionInput =
          profile === null
            ? input
            : {
                ...input,
                model: profile.model,
                ...(profile.temperature === null ? {} : { temperature: profile.temperature }),
                ...(profile.maxTokens === null ? {} : { maxTokens: profile.maxTokens }),
                ...(profile.systemPrompt === null || profile.systemPrompt.trim() === ''
                  ? {}
                  : {
                      messages: [
                        { role: 'system' as const, content: profile.systemPrompt },
                        ...input.messages,
                      ],
                    }),
              };
        yield* resolvedGateway.gateway.streamCompletion(effective);
      },
    }),
  };

  return {
    gateway,
    async provider() {
      const { resolution } = await resolved();
      return resolution.kind === 'none' ? null : resolution.kind;
    },
  };
}
