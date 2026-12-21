import type {
  AiGateway,
  CompletionChunk,
  CompletionInput,
  ModelCatalogItem,
} from './ai-gateway.js';
import { parseJsonLine, readLines, withTimeout } from './lines.js';

type JsonRecord = Record<string, unknown>;

export interface GoogleGatewayOptions {
  baseUrl: string;
  apiKey: string;
  fetcher?: typeof fetch;
  requestTimeoutMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/u, '');
}

function stripModelPrefix(model: string): string {
  return model.startsWith('models/') ? model.slice('models/'.length) : model;
}

function splitSystem(messages: CompletionInput['messages']): {
  system: string | undefined;
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
} {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  return {
    system: system === '' ? undefined : system,
    contents: messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role === 'assistant' ? ('model' as const) : ('user' as const),
        parts: [{ text: message.content }],
      })),
  };
}

function chunksOfFrame(frame: JsonRecord): CompletionChunk[] {
  const chunks: CompletionChunk[] = [];
  const candidate = (frame['candidates'] as JsonRecord[] | undefined)?.[0];
  const parts = ((candidate?.['content'] as JsonRecord | undefined)?.['parts'] ??
    []) as JsonRecord[];
  for (const part of parts) {
    if (typeof part['text'] === 'string' && part['text'] !== '') {
      chunks.push({ type: 'text', text: part['text'] });
    }
  }
  const usage = frame['usageMetadata'] as JsonRecord | undefined;
  if (usage !== undefined) {
    const number = (key: string): number | undefined => {
      const value = usage[key];
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    };
    const inputTokens = number('promptTokenCount');
    const outputTokens = number('candidatesTokenCount');
    const totalTokens = number('totalTokenCount');
    if (inputTokens !== undefined || outputTokens !== undefined || totalTokens !== undefined) {
      chunks.push({ type: 'usage', usage: { inputTokens, outputTokens, totalTokens } });
    }
  }
  if (typeof candidate?.['finishReason'] === 'string') {
    chunks.push({ type: 'done', finishReason: candidate['finishReason'] });
  }
  return chunks;
}

export class GoogleGateway implements AiGateway {
  private readonly fetcher: typeof fetch;
  private readonly requestTimeoutMs: number;

  constructor(private readonly options: GoogleGatewayOptions) {
    this.fetcher = options.fetcher ?? fetch;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  async listModels(signal?: AbortSignal): Promise<ModelCatalogItem[]> {
    const response = await this.fetcher(
      `${trimBase(this.options.baseUrl)}/v1beta/models?key=${encodeURIComponent(this.options.apiKey)}`,
      { signal: withTimeout(signal, this.requestTimeoutMs) },
    );
    if (!response.ok) throw new Error(`Google catalog failed: ${response.status}`);
    const body = (await response.json()) as { models?: JsonRecord[] };
    return (body.models ?? []).flatMap((item) => {
      const name = item['name'];
      if (typeof name !== 'string' || name === '') return [];
      return [
        {
          id: stripModelPrefix(name),
          gateway: 'google',
          ...(typeof item['displayName'] === 'string' ? { ownedBy: item['displayName'] } : {}),
        },
      ];
    });
  }

  async *streamCompletion(input: CompletionInput): AsyncIterable<CompletionChunk> {
    const { system, contents } = splitSystem(input.messages);
    const generationConfig = {
      ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
      ...(input.maxTokens === undefined ? {} : { maxOutputTokens: input.maxTokens }),
    };
    const model = encodeURIComponent(stripModelPrefix(input.model));
    const url =
      `${trimBase(this.options.baseUrl)}/v1beta/models/${model}:streamGenerateContent` +
      `?alt=sse&key=${encodeURIComponent(this.options.apiKey)}`;
    const response = await this.fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents,
        ...(system === undefined ? {} : { systemInstruction: { parts: [{ text: system }] } }),
        ...(Object.keys(generationConfig).length === 0 ? {} : { generationConfig }),
      }),
      signal: withTimeout(input.signal, this.requestTimeoutMs),
    });
    if (!response.ok || !response.body) {
      throw new Error(`Google completion failed: ${response.status}`);
    }
    for await (const line of readLines(response.body)) {
      if (!line.startsWith('data:')) continue;
      const frame = parseJsonLine(line.slice(5));
      if (frame === undefined) continue;
      yield* chunksOfFrame(frame);
    }
  }
}
