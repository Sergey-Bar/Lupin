/**
 * Typed TypeScript client for the Lupin API.
 *
 * The client owns URL building and error mapping; callers pass no raw fetch. A non-2xx
 * response becomes a `LupinApiError` carrying the API's stable `code`, never a status alone.
 */
export interface LupinClientOptions {
  baseUrl: string;
  token?: string;
  fetchImpl?: typeof fetch;
}

export interface RunSummary {
  id: string;
  status: string;
  [key: string]: unknown;
}

export interface RunList {
  runs: RunSummary[];
  nextCursor?: string | null;
}

export interface QuestionAnswer {
  source: 'rules';
  answer: string;
  citations: Array<{ kind: 'run' | 'test'; id: string; runId?: string }>;
  links: Array<{ label: string; to: string }>;
}

export class LupinApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'LupinApiError';
    this.status = status;
    this.code = code;
  }
}

export class LupinClient {
  private readonly baseUrl: string;
  private readonly token: string | undefined;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LupinClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/u, '');
    this.token = options.token;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.token !== undefined) headers.authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const payload = (await response.json()) as T & {
      error?: { code?: string; message?: string };
    };
    if (!response.ok) {
      throw new LupinApiError(
        response.status,
        payload.error?.code ?? 'UNKNOWN',
        payload.error?.message ?? `Lupin returned ${String(response.status)}`,
      );
    }
    return payload;
  }

  listRuns(limit = 50): Promise<RunList> {
    const query = new URLSearchParams({ limit: String(limit) });
    return this.request<RunList>('GET', `/api/v1/runs?${query.toString()}`);
  }

  getRun(id: string): Promise<RunSummary> {
    return this.request<RunSummary>('GET', `/api/v1/runs/${encodeURIComponent(id)}`);
  }

  ask(question: string): Promise<QuestionAnswer> {
    return this.request<QuestionAnswer>('POST', '/api/v1/copilot/ask', { question });
  }
}
