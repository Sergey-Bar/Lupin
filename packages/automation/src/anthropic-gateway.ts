import type {
  AiGateway,
  CompletionChunk,
  CompletionInput,
  ModelCatalogItem,
} from './ai-gateway.js';
import { parseJsonLine, readLines, withTimeout } from './lines.js';

type JsonRecord = Record<string, unknown>;

export interface AnthropicGatewayOptions {
  baseUrl: string;
  apiKey: string;
  fetcher?: typeof fetch;
  requestTimeoutMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const ANTHROPIC_VERSION = '2023-06-01';

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/u, '');
}

function headers(apiKey: string): Record<string, string> {
  return {
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
    'content-type': 'application/json',
  };
}

function splitMessages(messages: CompletionInput['messages']): {
  system: string | undefined;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
} {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  return {
    system: system === '' ? undefined : system,
    messages: messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({
        role: message.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        content: message.content,
      })),
  };
}

function mapTools(tools: unknown[] | undefined): unknown[] | undefined {
  if (tools === undefined || tools.length === 0) return undefined;
  const mapped = tools.flatMap((tool) => {
    if (typeof tool !== 'object' || tool === null) return [];
    const record = tool as JsonRecord;
    const fn = record['function'];
    const source = (typeof fn === 'object' && fn !== null ? fn : record) as JsonRecord;
    const name = source['name'];
    if (typeof name !== 'string' || name === '') return [];
    return [
      {
        name,
        ...(typeof source['description'] === 'string'
          ? { description: source['description'] }
          : {}),
        input_schema: source['parameters'] ?? { type: 'object', properties: {} },
      },
    ];
  });
  return mapped.length === 0 ? undefined : mapped;
}

interface ToolUseBlock {
  id: string;
  name: string;
  partial: string;
}

function toolUseOf(block: JsonRecord | undefined): ToolUseBlock | undefined {
  if (block?.['type'] !== 'tool_use') return undefined;
  return {
    id: typeof block['id'] === 'string' ? block['id'] : '',
    name: typeof block['name'] === 'string' ? block['name'] : '',
    partial: '',
  };
}

function parseInput(partial: string): unknown {
  if (partial.trim() === '') return {};
  try {
    return JSON.parse(partial) as unknown;
  } catch {
    return {};
  }
}

function messageStartChunks(frame: JsonRecord): CompletionChunk[] {
  const usage = (frame['message'] as JsonRecord | undefined)?.['usage'] as JsonRecord | undefined;
  const inputTokens = usage?.['input_tokens'];
  return typeof inputTokens === 'number' ? [{ type: 'usage', usage: { inputTokens } }] : [];
}

function blockStartChunks(frame: JsonRecord, tools: Map<number, ToolUseBlock>): CompletionChunk[] {
  const index = typeof frame['index'] === 'number' ? frame['index'] : 0;
  const block = toolUseOf(frame['content_block'] as JsonRecord | undefined);
  if (block !== undefined) tools.set(index, block);
  return [];
}

function blockDeltaChunks(frame: JsonRecord, tools: Map<number, ToolUseBlock>): CompletionChunk[] {
  const index = typeof frame['index'] === 'number' ? frame['index'] : 0;
  const delta = frame['delta'] as JsonRecord | undefined;
  if (delta?.['type'] === 'text_delta' && typeof delta['text'] === 'string') {
    return delta['text'] === '' ? [] : [{ type: 'text', text: delta['text'] }];
  }
  const tool = tools.get(index);
  if (
    delta?.['type'] === 'input_json_delta' &&
    tool !== undefined &&
    typeof delta['partial_json'] === 'string'
  ) {
    tool.partial += delta['partial_json'];
  }
  return [];
}

function blockStopChunks(frame: JsonRecord, tools: Map<number, ToolUseBlock>): CompletionChunk[] {
  const index = typeof frame['index'] === 'number' ? frame['index'] : 0;
  const tool = tools.get(index);
  if (tool === undefined) return [];
  tools.delete(index);
  return [
    {
      type: 'tool-call',
      call: { id: tool.id, name: tool.name, input: parseInput(tool.partial) },
    },
  ];
}

function messageDeltaChunks(frame: JsonRecord): CompletionChunk[] {
  const chunks: CompletionChunk[] = [];
  const outputTokens = (frame['usage'] as JsonRecord | undefined)?.['output_tokens'];
  if (typeof outputTokens === 'number') {
    chunks.push({
      type: 'usage',
      usage: { outputTokens, totalTokens: outputTokens },
    });
  }
  const delta = frame['delta'] as JsonRecord | undefined;
  if (typeof delta?.['stop_reason'] === 'string') {
    chunks.push({ type: 'done', finishReason: delta['stop_reason'] });
  }
  return chunks;
}

function chunksOfFrame(frame: JsonRecord, tools: Map<number, ToolUseBlock>): CompletionChunk[] {
  switch (frame['type']) {
    case 'message_start':
      return messageStartChunks(frame);
    case 'content_block_start':
      return blockStartChunks(frame, tools);
    case 'content_block_delta':
      return blockDeltaChunks(frame, tools);
    case 'content_block_stop':
      return blockStopChunks(frame, tools);
    case 'message_delta':
      return messageDeltaChunks(frame);
    default:
      return [];
  }
}

export class AnthropicGateway implements AiGateway {
  private readonly fetcher: typeof fetch;
  private readonly requestTimeoutMs: number;

  constructor(private readonly options: AnthropicGatewayOptions) {
    this.fetcher = options.fetcher ?? fetch;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  async listModels(signal?: AbortSignal): Promise<ModelCatalogItem[]> {
    const response = await this.fetcher(`${trimBase(this.options.baseUrl)}/v1/models`, {
      headers: headers(this.options.apiKey),
      signal: withTimeout(signal, this.requestTimeoutMs),
    });
    if (!response.ok) throw new Error(`Anthropic catalog failed: ${response.status}`);
    const body = (await response.json()) as { data?: JsonRecord[] };
    return (body.data ?? []).flatMap((item) => {
      const id = item['id'];
      if (typeof id !== 'string' || id === '') return [];
      return [
        {
          id,
          gateway: 'anthropic',
          ...(typeof item['display_name'] === 'string' ? { ownedBy: item['display_name'] } : {}),
        },
      ];
    });
  }

  async *streamCompletion(input: CompletionInput): AsyncIterable<CompletionChunk> {
    const { system, messages } = splitMessages(input.messages);
    const tools = mapTools(input.tools);
    const response = await this.fetcher(`${trimBase(this.options.baseUrl)}/v1/messages`, {
      method: 'POST',
      headers: headers(this.options.apiKey),
      body: JSON.stringify({
        model: input.model,
        max_tokens: input.maxTokens ?? 4096,
        stream: true,
        messages,
        ...(system === undefined ? {} : { system }),
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
        ...(tools === undefined ? {} : { tools }),
      }),
      signal: withTimeout(input.signal, this.requestTimeoutMs),
    });
    if (!response.ok || !response.body) {
      throw new Error(`Anthropic completion failed: ${response.status}`);
    }
    const toolsInFlight = new Map<number, ToolUseBlock>();
    for await (const line of readLines(response.body)) {
      if (!line.startsWith('data:')) continue;
      const frame = parseJsonLine(line.slice(5));
      if (frame === undefined) continue;
      yield* chunksOfFrame(frame, toolsInFlight);
    }
  }
}
