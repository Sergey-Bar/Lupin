import { describe, expect, it, vi } from 'vitest';
import type { AiGateway } from '@lupin/automation';
import { createSettingsService } from '../services/settings-service.js';
import { resolveAiGateway } from './ai-gateway.js';
import { createLiveAiGateway } from './live-ai-gateway.js';

/** A settings service whose saved values are a plain map, so the test needs no database. */
function memorySettings(saved: Record<string, string>) {
  const base = createSettingsService({ workspaceId: 'ws-1', env: {} });
  return { ...base, resolve: async (key: string) => saved[key] ?? (await base.resolve(key)) };
}

const stub = (id: string): AiGateway => ({
  listModels: async () => [{ id, gateway: 'ollama' }] as never,
  streamCompletion: () => ({ async *[Symbol.asyncIterator]() {} }) as never,
});

describe('the live AI gateway', () => {
  it('lists the saved model first, so every caller that takes the first model uses it', async () => {
    const saved: Record<string, string> = { 'ai.ollamaBaseUrl': 'http://a:1' };
    const two: AiGateway = {
      ...stub('x'),
      listModels: async () => [{ id: 'llama3.1:8b' }, { id: 'qwen2.5-coder:7b' }] as never,
    };
    const build = vi.fn(() => ({ kind: 'ollama' as const, gateway: two }));
    const live = createLiveAiGateway(memorySettings(saved), { build });
    const ids = async () => (await live.gateway.listModels()).map((model) => model.id);
    expect(await ids()).toEqual(['llama3.1:8b', 'qwen2.5-coder:7b']);
    saved['ai.model'] = 'qwen2.5-coder:7b';
    expect(await ids()).toEqual(['qwen2.5-coder:7b', 'llama3.1:8b']);
    // Choosing a model is not a new provider: the gateway is not rebuilt for it.
    expect(build).toHaveBeenCalledTimes(1);
    // A model the provider no longer offers is not invented; the provider's own order stands.
    saved['ai.model'] = 'gone:1b';
    expect(await ids()).toEqual(['llama3.1:8b', 'qwen2.5-coder:7b']);
  });

  it('uses a provider saved after startup, without a restart', async () => {
    const saved: Record<string, string> = {};
    const build = vi.fn((env: Parameters<typeof resolveAiGateway>[0]) =>
      env?.OLLAMA_BASE_URL
        ? { kind: 'ollama' as const, gateway: stub(env.OLLAMA_BASE_URL) }
        : resolveAiGateway(env),
    );
    const live = createLiveAiGateway(memorySettings(saved), { build });
    await expect(live.gateway.listModels()).rejects.toThrow('no model provider is configured');
    saved['ai.ollamaBaseUrl'] = 'http://ollama:11434';
    expect(await live.gateway.listModels()).toEqual([
      { id: 'http://ollama:11434', gateway: 'ollama' },
    ]);
    expect(await live.provider()).toBe('ollama');
  });

  it('builds a gateway once per configuration, and again when it changes', async () => {
    const saved: Record<string, string> = { 'ai.ollamaBaseUrl': 'http://a:1' };
    const build = vi.fn((env: Parameters<typeof resolveAiGateway>[0]) => ({
      kind: 'ollama' as const,
      gateway: stub(env?.OLLAMA_BASE_URL ?? ''),
    }));
    const live = createLiveAiGateway(memorySettings(saved), { build });
    await live.gateway.listModels();
    await live.gateway.listModels();
    expect(build).toHaveBeenCalledTimes(1);
    saved['ai.ollamaBaseUrl'] = 'http://b:1';
    expect(await live.gateway.listModels()).toEqual([{ id: 'http://b:1', gateway: 'ollama' }]);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('decorates each resolution with its own provider name', async () => {
    const decorate = vi.fn((gateway: AiGateway, _provider: string) => gateway);
    const live = createLiveAiGateway(memorySettings({ 'ai.ollamaBaseUrl': 'http://a:1' }), {
      build: () => ({ kind: 'ollama', gateway: stub('x') }),
      decorate,
    });
    await live.gateway.listModels();
    expect(decorate).toHaveBeenCalledWith(expect.anything(), 'ollama');
  });

  it('fails a stream on its first chunk when nothing is configured', async () => {
    const live = createLiveAiGateway(memorySettings({}));
    const stream = live.gateway.streamCompletion({ model: 'm', messages: [] } as never);
    await expect(stream[Symbol.asyncIterator]().next()).rejects.toThrow('no model provider');
    expect(await live.provider()).toBeNull();
  });

  it('uses an approved active model profile for provider, endpoint and model', async () => {
    const events: unknown[] = [];
    const seen: unknown[] = [];
    const capture: AiGateway = {
      listModels: async () => [{ id: 'other-model' }, { id: 'profile-model' }] as never,
      streamCompletion: (input) => ({
        async *[Symbol.asyncIterator]() {
          seen.push(input);
          yield { type: 'done', finishReason: 'stop' } as never;
        },
      }),
    };
    const build = vi.fn((env: Parameters<typeof resolveAiGateway>[0]) => {
      events.push(env);
      return { kind: 'ollama' as const, gateway: capture };
    });
    let profile: null | {
      provider: 'kilo' | 'ollama';
      model: string;
      endpoint: string;
      temperature: number | null;
      maxTokens: number | null;
      systemPrompt: string | null;
      zeroDataRetention: boolean;
    } = {
      provider: 'ollama',
      model: 'profile-model',
      endpoint: 'http://approved-ollama:11434',
      temperature: 0.1,
      maxTokens: 2048,
      systemPrompt: 'Use the approved instructions.',
      zeroDataRetention: false,
    };
    const live = createLiveAiGateway(memorySettings({ 'ai.ollamaBaseUrl': 'http://settings:1' }), {
      build,
      activeProfile: async () => profile,
    });
    expect(await live.gateway.listModels()).toEqual([
      { id: 'profile-model' },
      { id: 'other-model' },
    ]);
    expect(events[0]).toMatchObject({ OLLAMA_BASE_URL: 'http://approved-ollama:11434' });
    expect((events[0] as Record<string, unknown> | undefined)?.KILO_GATEWAY_URL).toBeUndefined();
    const chunks = [];
    for await (const chunk of live.gateway.streamCompletion({
      model: 'client-chosen',
      messages: [{ role: 'user', content: 'hello' }],
    })) {
      chunks.push(chunk);
    }
    expect(chunks).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      model: 'profile-model',
      temperature: 0.1,
      maxTokens: 2048,
      messages: [
        { role: 'system', content: 'Use the approved instructions.' },
        { role: 'user', content: 'hello' },
      ],
    });
    expect(await live.provider()).toBe('ollama');

    // A profile change rebuilds the gateway and wins over the fallback settings.
    profile = null;
    expect(await live.gateway.listModels()).toEqual([
      { id: 'other-model' },
      { id: 'profile-model' },
    ]);
    expect(events[1]).toMatchObject({ OLLAMA_BASE_URL: 'http://settings:1' });
    expect(build).toHaveBeenCalledTimes(3);
  });

  it('uses an active Kilo profile endpoint while keeping the configured API key', async () => {
    const events: unknown[] = [];
    const build = vi.fn((env: Parameters<typeof resolveAiGateway>[0]) => {
      events.push(env);
      return { kind: 'kilo' as const, gateway: stub('kilo-model') };
    });
    const live = createLiveAiGateway(
      memorySettings({ 'ai.apiKey': 'configured-key', 'ai.ollamaBaseUrl': 'http://ollama:1' }),
      {
        build,
        activeProfile: async () => ({
          provider: 'kilo',
          model: 'kilo-profile-model',
          endpoint: 'https://approved-kilo.test',
          temperature: null,
          maxTokens: null,
          systemPrompt: null,
          zeroDataRetention: false,
        }),
      },
    );
    expect(await live.gateway.listModels()).toEqual([{ id: 'kilo-model', gateway: 'ollama' }]);
    expect(events[0]).toEqual({
      KILO_GATEWAY_URL: 'https://approved-kilo.test',
      KILO_API_KEY: 'configured-key',
    });
    expect(await live.provider()).toBe('kilo');
  });

  it('maps every profile provider to its environment without leaking another provider endpoint', async () => {
    const cases = [
      ['kilo', { KILO_GATEWAY_URL: 'http://profile', KILO_API_KEY: 'k' }],
      ['openai-compatible', { OPENAI_BASE_URL: 'http://profile', OPENAI_API_KEY: 'k' }],
      ['vllm', { VLLM_BASE_URL: 'http://profile' }],
      ['anthropic', { ANTHROPIC_BASE_URL: 'http://profile', ANTHROPIC_API_KEY: 'k' }],
      ['google', { GEMINI_BASE_URL: 'http://profile', GEMINI_API_KEY: 'k' }],
      ['ollama', { OLLAMA_BASE_URL: 'http://profile' }],
    ] as const;
    for (const [provider, expected] of cases) {
      const events: unknown[] = [];
      const live = createLiveAiGateway(memorySettings({ 'ai.apiKey': 'k' }), {
        build: (env) => {
          events.push(env);
          return { kind: 'none', reason: 'captured' };
        },
        activeProfile: async () => ({
          provider,
          model: 'profile-model',
          endpoint: 'http://profile',
          temperature: null,
          maxTokens: null,
          systemPrompt: null,
          zeroDataRetention: false,
        }),
      });
      expect(await live.provider()).toBeNull();
      expect(events[0]).toEqual(expected);
    }
  });

  it('redacts secret shapes before any provider receives the prompt', async () => {
    const fakeToken = ['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_');
    const promptSecret = ['api', 'key=supersecret123456'].join('_');
    const seen: Array<{ messages: Array<{ content: string }> }> = [];
    const capture: AiGateway = {
      listModels: async () => [],
      streamCompletion: (input) => ({
        async *[Symbol.asyncIterator]() {
          seen.push({ messages: input.messages });
          yield { type: 'text', text: 'ok' } as never;
        },
      }),
    };
    const build = vi.fn(() => ({ kind: 'openai-compatible' as const, gateway: capture }));
    const live = createLiveAiGateway(memorySettings({ 'ai.ollamaBaseUrl': 'http://fallback' }), {
      build,
      activeProfile: async () => ({
        provider: 'openai-compatible',
        model: 'm',
        endpoint: 'https://cloud.test',
        temperature: null,
        maxTokens: null,
        systemPrompt: promptSecret,
        zeroDataRetention: true,
      }),
    });
    const chunks = [];
    for await (const chunk of live.gateway.streamCompletion({
      model: 'm',
      messages: [{ role: 'user', content: `please use ${fakeToken} here` }],
    })) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual([{ type: 'text', text: 'ok' }]);
    const sent = JSON.stringify(seen[0]?.messages ?? []);
    expect(sent).not.toContain('ghp_');
    expect(sent).not.toContain('supersecret123456');
    expect(sent).toContain('[redacted]');
    // Zero-data-retention means no silent fallback resolution was even built.
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('falls back to the installation provider after an immediate primary failure and reports it', async () => {
    const primary: AiGateway = {
      listModels: async () => {
        throw new Error('primary catalog down');
      },
      streamCompletion: () => ({
        async *[Symbol.asyncIterator]() {
          throw new Error('primary down');
          yield { type: 'text', text: 'never' } as never;
        },
      }),
    };
    const fallback: AiGateway = {
      listModels: async () => [{ id: 'fallback-model' }] as never,
      streamCompletion: () =>
        ({
          async *[Symbol.asyncIterator]() {
            yield { type: 'text', text: 'fallback' } as never;
          },
        }) as never,
    };
    const build = vi.fn((env: Parameters<typeof resolveAiGateway>[0]) =>
      env?.OLLAMA_BASE_URL === 'http://primary'
        ? { kind: 'ollama' as const, gateway: primary }
        : { kind: 'ollama' as const, gateway: fallback },
    );
    const onFallback = vi.fn();
    const live = createLiveAiGateway(memorySettings({ 'ai.ollamaBaseUrl': 'http://fallback' }), {
      build,
      onFallback,
      activeProfile: async () => ({
        provider: 'ollama',
        model: 'profile-model',
        endpoint: 'http://primary',
        temperature: null,
        maxTokens: null,
        systemPrompt: null,
        zeroDataRetention: false,
      }),
    });
    expect(await live.gateway.listModels()).toEqual([{ id: 'fallback-model' }]);
    const text: string[] = [];
    for await (const chunk of live.gateway.streamCompletion({
      model: 'profile-model',
      messages: [{ role: 'user', content: 'hello' }],
    })) {
      if (chunk.type === 'text') text.push(chunk.text);
    }
    expect(text.join('')).toBe('fallback');
    expect(onFallback).toHaveBeenCalledWith('ollama', 'ollama');
  });

  it('does not fall back from a zero-data-retention profile, and rethrows a failure after a chunk', async () => {
    const failing: AiGateway = {
      listModels: async () => [],
      streamCompletion: () => ({
        async *[Symbol.asyncIterator]() {
          throw new Error('primary down');
          yield { type: 'text', text: 'never' } as never;
        },
      }),
    };
    const build = vi.fn(() => ({ kind: 'ollama' as const, gateway: failing }));
    const onFallback = vi.fn();
    const zdr = createLiveAiGateway(memorySettings({ 'ai.ollamaBaseUrl': 'http://fallback' }), {
      build,
      onFallback,
      activeProfile: async () => ({
        provider: 'ollama',
        model: 'm',
        endpoint: 'http://primary',
        temperature: null,
        maxTokens: null,
        systemPrompt: null,
        zeroDataRetention: true,
      }),
    });
    await expect(async () => {
      for await (const _chunk of zdr.gateway.streamCompletion({
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
      })) {
        // no chunk is expected
      }
    }).rejects.toThrow('primary down');
    expect(onFallback).not.toHaveBeenCalled();
    expect(build).toHaveBeenCalledTimes(1);

    const partial: AiGateway = {
      listModels: async () => [],
      streamCompletion: () => ({
        async *[Symbol.asyncIterator]() {
          yield { type: 'text', text: 'partial' } as never;
          throw new Error('mid-stream failure');
        },
      }),
    };
    const partialBuild = vi.fn((env: Parameters<typeof resolveAiGateway>[0]) =>
      env?.OLLAMA_BASE_URL === 'http://primary'
        ? { kind: 'ollama' as const, gateway: partial }
        : { kind: 'ollama' as const, gateway: failing },
    );
    const fallbackNever = vi.fn();
    const mid = createLiveAiGateway(memorySettings({ 'ai.ollamaBaseUrl': 'http://fallback' }), {
      build: partialBuild,
      onFallback: fallbackNever,
      activeProfile: async () => ({
        provider: 'ollama',
        model: 'm',
        endpoint: 'http://primary',
        temperature: null,
        maxTokens: null,
        systemPrompt: null,
        zeroDataRetention: false,
      }),
    });
    await expect(async () => {
      for await (const _chunk of mid.gateway.streamCompletion({
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
      })) {
        // first chunk yielded, then the failure is rethrown rather than switching providers mid-stream
      }
    }).rejects.toThrow('mid-stream failure');
    expect(fallbackNever).not.toHaveBeenCalled();
  });
});
