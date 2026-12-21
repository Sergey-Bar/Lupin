import { describe, expect, it } from 'vitest';
import { AnthropicGateway, GoogleGateway } from './index.js';

type Handler = (url: string, init: RequestInit) => Promise<Response> | Response;

function fakeFetch(handler: Handler) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return handler(call.url, call.init);
  };
  return { fetcher: fetcher as unknown as typeof fetch, calls };
}

function sse(lines: string[]): Response {
  return new Response(`${lines.join('\n')}\n`, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

async function collect(iterable: AsyncIterable<unknown>): Promise<unknown[]> {
  const chunks: unknown[] = [];
  for await (const chunk of iterable) chunks.push(chunk);
  return chunks;
}

const anthropicBody = (init: RequestInit): Record<string, unknown> =>
  JSON.parse(String(init.body)) as Record<string, unknown>;

describe('AnthropicGateway', () => {
  it('lists models with the API key and version header, skipping unusable rows', async () => {
    const { fetcher, calls } = fakeFetch(() =>
      Response.json({
        data: [
          { id: 'claude-sonnet-4', display_name: 'Claude Sonnet 4' },
          { id: 'claude-haiku-4' },
          { id: '' },
          { display_name: 'no id' },
        ],
      }),
    );
    const gateway = new AnthropicGateway({
      baseUrl: 'https://anthropic.test/',
      apiKey: 'k',
      fetcher,
    });
    expect(await gateway.listModels()).toEqual([
      { id: 'claude-sonnet-4', gateway: 'anthropic', ownedBy: 'Claude Sonnet 4' },
      { id: 'claude-haiku-4', gateway: 'anthropic' },
    ]);
    expect(calls[0]?.url).toBe('https://anthropic.test/v1/models');
    expect(calls[0]?.init.headers).toMatchObject({
      'x-api-key': 'k',
      'anthropic-version': '2023-06-01',
    });
    const empty = new AnthropicGateway({
      baseUrl: 'https://anthropic.test',
      apiKey: 'k',
      fetcher: fakeFetch(() => Response.json({})).fetcher,
    });
    expect(await empty.listModels()).toEqual([]);
    const failing = new AnthropicGateway({
      baseUrl: 'https://anthropic.test',
      apiKey: 'k',
      fetcher: fakeFetch(() => new Response('no', { status: 401 })).fetcher,
    });
    await expect(failing.listModels()).rejects.toThrow(/Anthropic catalog failed: 401/);
  });

  it('streams text, usage and the stop reason from the Messages API', async () => {
    const { fetcher, calls } = fakeFetch((_url, init) => {
      expect(anthropicBody(init)).toMatchObject({
        model: 'claude-sonnet-4',
        max_tokens: 1024,
        temperature: 0.2,
        system: 'Be brief.\n\nBe exact.',
        stream: true,
        messages: [
          { role: 'user', content: 'hello' },
          { role: 'assistant', content: 'hi' },
          { role: 'user', content: 'bye' },
        ],
        tools: [
          {
            name: 'lookup',
            description: 'Find a record',
            input_schema: { type: 'object', properties: { q: { type: 'string' } } },
          },
          { name: 'direct', input_schema: { type: 'object', properties: {} } },
        ],
      });
      return sse([
        'event: message_start',
        'data: {"type":"message_start","message":{"usage":{"input_tokens":12}}}',
        'event: content_block_delta',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}',
        'event: message_delta',
        'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}',
      ]);
    });
    const gateway = new AnthropicGateway({
      baseUrl: 'https://anthropic.test',
      apiKey: 'k',
      fetcher,
    });
    const chunks = await collect(
      gateway.streamCompletion({
        model: 'claude-sonnet-4',
        temperature: 0.2,
        maxTokens: 1024,
        tools: [
          {
            type: 'function',
            function: {
              name: 'lookup',
              description: 'Find a record',
              parameters: { type: 'object', properties: { q: { type: 'string' } } },
            },
          },
          { name: 'direct' },
          { name: '' },
          { function: {} },
          'not-a-tool',
        ],
        messages: [
          { role: 'system', content: 'Be brief.' },
          { role: 'system', content: 'Be exact.' },
          { role: 'user', content: 'hello' },
          { role: 'assistant', content: 'hi' },
          { role: 'tool', content: 'bye' },
        ],
      }),
    );
    expect(chunks).toEqual([
      { type: 'usage', usage: { inputTokens: 12 } },
      { type: 'text', text: 'Hello' },
      { type: 'usage', usage: { outputTokens: 3, totalTokens: 3 } },
      { type: 'done', finishReason: 'end_turn' },
    ]);
    expect(calls[0]?.url).toBe('https://anthropic.test/v1/messages');
    expect(calls[0]?.init.headers).toMatchObject({
      'x-api-key': 'k',
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    });
  });

  it('skips unusable frames, ignores frames without a payload, and emits no tools for an empty list', async () => {
    const { fetcher, calls } = fakeFetch(() =>
      sse([
        'event: ping',
        'data: not-json',
        'data: {"type":"unknown"}',
        'data: {"type":"message_start"}',
        'data: {"type":"content_block_start","index":1,"content_block":{"type":"text"}}',
        'data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"t","name":"n"}}',
        'data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":""}}',
        'data: {"type":"content_block_delta","index":1,"delta":{"type":"other"}}',
        'data: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":3}}',
        'data: {"type":"content_block_delta","index":9,"delta":{"type":"input_json_delta","partial_json":"{}"}}',
        'data: {"type":"content_block_stop","index":9}',
        'data: {"type":"content_block_stop","index":2}',
        'data: {"type":"message_delta"}',
      ]),
    );
    const gateway = new AnthropicGateway({
      baseUrl: 'https://anthropic.test',
      apiKey: 'k',
      fetcher,
    });
    expect(
      await collect(gateway.streamCompletion({ model: 'm', messages: [], tools: [] })),
    ).toEqual([{ type: 'tool-call', call: { id: 't', name: 'n', input: {} } }]);
    expect(anthropicBody(calls[0]?.init ?? {})).not.toHaveProperty('tools');
    expect(anthropicBody(calls[0]?.init ?? {})).not.toHaveProperty('system');
    expect(anthropicBody(calls[0]?.init ?? {})).not.toHaveProperty('temperature');
  });

  it('assembles streamed tool input, tolerates malformed input JSON and rejects failed responses', async () => {
    const { fetcher } = fakeFetch(() =>
      sse([
        'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"lookup"}}',
        'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"q\\":"}}',
        'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\\"x\\"}"}}',
        'data: {"type":"content_block_stop","index":0}',
        'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_2","name":"broken"}}',
        'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{"}}',
        'data: {"type":"content_block_stop","index":1}',
      ]),
    );
    const gateway = new AnthropicGateway({
      baseUrl: 'https://anthropic.test',
      apiKey: 'k',
      fetcher,
    });
    expect(await collect(gateway.streamCompletion({ model: 'm', messages: [] }))).toEqual([
      { type: 'tool-call', call: { id: 'toolu_1', name: 'lookup', input: { q: 'x' } } },
      { type: 'tool-call', call: { id: 'toolu_2', name: 'broken', input: {} } },
    ]);
    const failing = new AnthropicGateway({
      baseUrl: 'https://anthropic.test',
      apiKey: 'k',
      fetcher: fakeFetch(() => new Response('no', { status: 401 })).fetcher,
    });
    await expect(collect(failing.streamCompletion({ model: 'm', messages: [] }))).rejects.toThrow(
      /Anthropic completion failed: 401/,
    );
    const noBody = new AnthropicGateway({
      baseUrl: 'https://anthropic.test',
      apiKey: 'k',
      fetcher: fakeFetch(() => new Response(null, { status: 200 })).fetcher,
    });
    await expect(collect(noBody.streamCompletion({ model: 'm', messages: [] }))).rejects.toThrow(
      /Anthropic completion failed: 200/,
    );
  });
});

describe('GoogleGateway', () => {
  it('lists Gemini models, strips the models/ prefix and skips unusable rows', async () => {
    const { fetcher, calls } = fakeFetch(() =>
      Response.json({
        models: [
          { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro' },
          { name: 'models/gemini-2.5-flash' },
          { name: '' },
          { displayName: 'no name' },
        ],
      }),
    );
    const gateway = new GoogleGateway({
      baseUrl: 'https://gemini.test/',
      apiKey: 'g',
      fetcher,
    });
    expect(await gateway.listModels()).toEqual([
      { id: 'gemini-2.5-pro', gateway: 'google', ownedBy: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash', gateway: 'google' },
    ]);
    expect(calls[0]?.url).toBe('https://gemini.test/v1beta/models?key=g');
    const empty = new GoogleGateway({
      baseUrl: 'https://gemini.test',
      apiKey: 'g',
      fetcher: fakeFetch(() => Response.json({})).fetcher,
    });
    expect(await empty.listModels()).toEqual([]);
    const failing = new GoogleGateway({
      baseUrl: 'https://gemini.test',
      apiKey: 'g',
      fetcher: fakeFetch(() => new Response('no', { status: 403 })).fetcher,
    });
    await expect(failing.listModels()).rejects.toThrow(/Google catalog failed: 403/);
  });

  it('streams text, usage and finish reason from generateContent SSE', async () => {
    const { fetcher, calls } = fakeFetch((url, init) => {
      expect(url).toBe(
        'https://gemini.test/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse&key=g',
      );
      expect(JSON.parse(String(init.body))).toMatchObject({
        systemInstruction: { parts: [{ text: 'Be brief.' }] },
        contents: [
          { role: 'user', parts: [{ text: 'hello' }] },
          { role: 'model', parts: [{ text: 'hi' }] },
          { role: 'user', parts: [{ text: 'bye' }] },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 512 },
      });
      return sse([
        'event: ping',
        'data: not-json',
        'data: {"candidates":[{"content":{"parts":[{"text":"Hi"},{"text":""},{"other":1}]}}]}',
        'data: {"candidates":[{"content":{"parts":[{"text":" there"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":8,"candidatesTokenCount":2,"totalTokenCount":10}}',
      ]);
    });
    const gateway = new GoogleGateway({ baseUrl: 'https://gemini.test', apiKey: 'g', fetcher });
    const chunks = await collect(
      gateway.streamCompletion({
        model: 'models/gemini-2.5-pro',
        temperature: 0.1,
        maxTokens: 512,
        messages: [
          { role: 'system', content: 'Be brief.' },
          { role: 'user', content: 'hello' },
          { role: 'assistant', content: 'hi' },
          { role: 'tool', content: 'bye' },
        ],
      }),
    );
    expect(chunks).toEqual([
      { type: 'text', text: 'Hi' },
      { type: 'text', text: ' there' },
      { type: 'usage', usage: { inputTokens: 8, outputTokens: 2, totalTokens: 10 } },
      { type: 'done', finishReason: 'STOP' },
    ]);
    expect(calls[0]?.init.method).toBe('POST');
  });

  it('omits empty configuration and handles frames without candidates or usage', async () => {
    const { fetcher, calls } = fakeFetch(() =>
      sse([
        'data: {"candidates":[]}',
        'data: {"candidates":[{"content":{}}]}',
        'data: {"candidates":[{"content":{"parts":[]},"finishReason":"MAX_TOKENS"}],"usageMetadata":{}}',
      ]),
    );
    const gateway = new GoogleGateway({ baseUrl: 'https://gemini.test', apiKey: 'g', fetcher });
    const chunks = await collect(
      gateway.streamCompletion({
        model: 'gemini-2.5-flash',
        messages: [{ role: 'user', content: 'hello' }],
      }),
    );
    expect(chunks).toEqual([{ type: 'done', finishReason: 'MAX_TOKENS' }]);
    const body = JSON.parse(String(calls[0]?.init.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty('systemInstruction');
    expect(body).not.toHaveProperty('generationConfig');
    const failing = new GoogleGateway({
      baseUrl: 'https://gemini.test',
      apiKey: 'g',
      fetcher: fakeFetch(() => new Response('no', { status: 429 })).fetcher,
    });
    await expect(collect(failing.streamCompletion({ model: 'm', messages: [] }))).rejects.toThrow(
      /Google completion failed: 429/,
    );
    const noBody = new GoogleGateway({
      baseUrl: 'https://gemini.test',
      apiKey: 'g',
      fetcher: fakeFetch(() => new Response(null, { status: 200 })).fetcher,
    });
    await expect(collect(noBody.streamCompletion({ model: 'm', messages: [] }))).rejects.toThrow(
      /Google completion failed: 200/,
    );
  });
});
