import { z } from 'zod/v4';
import {
  BranchVerdictPortfolioSchema,
  CampaignPageSchema,
  CampaignPlanPreviewSchema,
  CampaignSchema,
  IssueLinkSchema,
  ReleaseSignoffListSchema,
  ReleaseSignoffSchema,
  type BranchVerdictPortfolio,
  type Campaign,
  type CampaignPage,
  type CampaignPlanPreview,
  type CampaignPreset,
  type ClusterIssueBody,
  type IssueLink,
  type ReleaseSignoff,
  type SignoffBody,
  type StartCampaignBody,
} from '@lupin/shared-contracts';
import {
  AnalyticsTrendSchema,
  CopilotAnswerSchema,
  ProjectDetailResponseSchema,
  ProjectHistorySchema,
  ProjectListResponseSchema,
  QaFlakyResponseSchema,
  QaInsightsSchema,
  QaGapsResponseSchema,
  QaHollowResponseSchema,
  QaScoreSchema,
  QaStructureResponseSchema,
  ReleaseReadinessCardSchema,
  RepoScanSchema,
  type AnalyticsTrend,
  type CopilotAnswer,
  type ProjectDetailResponse,
  type ProjectHistory,
  type QaFlakyResponse,
  type QaGapsResponse,
  type QaHollowResponse,
  type QaInsights,
  type QaScore,
  type QaStructureResponse,
  type RegisteredProject,
  type ReleaseReadinessCard,
  type RepoScan,
} from './qa.js';

/**
 * The command center's data layer.
 *
 * ## Every response is parsed, and every path is built here
 *
 * Two rules that together make this file the only place a QA number can enter the
 * client. Nothing else calls `fetch`, so nothing else can render a response that
 * was never validated — and no screen builds a URL by concatenation, so no screen
 * can construct a path with a project id in it.
 *
 * The schemas are the **server's** contracts, imported from `@lupin/shared-contracts`
 * rather than re-declared. A copy is a second authority that disagrees the first time
 * a field is added, which is the defect `RUN_PHASES` was and the one this package
 * exists to not repeat.
 */

export interface QaClient {
  listProjects(): Promise<RegisteredProject[]>;
  getProject(projectId: string): Promise<ProjectDetailResponse>;
  getScore(projectId: string): Promise<QaScore>;
  getGaps(projectId: string): Promise<QaGapsResponse>;
  getHollow(projectId: string): Promise<QaHollowResponse>;
  getFlaky(projectId: string): Promise<QaFlakyResponse>;
  getStructure(projectId: string): Promise<QaStructureResponse>;
  askCopilot(projectId: string, question: string): Promise<CopilotAnswer>;
  /** Every tool, report and capability in the repository. `fresh` skips the server's cache. */
  getScan(projectId: string, fresh?: boolean): Promise<RepoScan>;
  /** "Run everything": the server scans, orders and starts, and returns one campaign. */
  /** What a preset would run, from the server's planner, before it runs. */
  getCampaignPlan(projectId: string, preset: CampaignPreset): Promise<CampaignPlanPreview>;
  startCampaign(projectId: string, body: StartCampaignBody): Promise<Campaign>;
  getCampaign(projectId: string, campaignId: string): Promise<Campaign>;
  /** A campaign by its own id, so a bookmark needs no project scope. */
  getCampaignById(campaignId: string): Promise<Campaign>;
  listCampaigns(projectId: string, limit?: number): Promise<CampaignPage>;
  /** The branch verdict: one answer per enabled project, and the monorepo aggregate. */
  getBranchVerdict(
    branch: string,
    commit: string,
    repoPath?: string,
  ): Promise<BranchVerdictPortfolio>;
  /** Run history as a daily series, with the window before it for comparison. */
  getTrend(days: number, projectId?: string): Promise<AnalyticsTrend>;
  /** Flaky tests, slow tests, the failure heatmap, MTTR and branches, plus the digest. */
  getInsights(days: number, projectId?: string): Promise<QaInsights>;
  /** Coverage and health readings over time, one an hour at most. */
  getHistory(projectId: string, days: number): Promise<ProjectHistory>;
  /** Go, caution or no-go, with every reason. */
  getReadiness(projectId: string, days?: number): Promise<ReleaseReadinessCard>;
  startRun(
    projectId: string,
    commandId: string,
    idempotencyKey: string,
  ): Promise<{ runId: string }>;
  /** The issue each of these failure-cluster signatures already has (plan Wave 1 task 3). */
  clusterIssues?(projectId: string, signatures: string[]): Promise<Record<string, IssueLink>>;
  /** Opens an issue for a failure cluster, or answers with the one it already has. */
  openClusterIssue?(body: ClusterIssueBody): Promise<IssueLink>;
  /** Release sign-offs for a project, newest first (plan Wave 1 task 5). */
  listSignoffs(projectId: string): Promise<ReleaseSignoff[]>;
  /** Records a ship or hold; the server records the verdict it computes. */
  signOff(projectId: string, body: SignoffBody): Promise<ReleaseSignoff>;
}

/** What a response must look like for `getJson` to accept it. */
type Schema<T> = z.ZodType<T>;

export class QaApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(`API answered ${String(status)}`);
    this.name = 'QaApiError';
  }
}

/**
 * The HTTP client.
 *
 * `credentials: 'include'` on every call, matching `lib/api.ts`. The command center
 * is behind the same session as the rest of the dashboard, and a client that
 * fetched one without a cookie would fail only for the reader whose session it did
 * not send.
 */
export function createQaClient(baseUrl = '', fetchImpl: typeof fetch = fetch): QaClient {
  const url = (path: string): string => `${baseUrl}${path}`;
  const auth = { credentials: 'include' } as const;

  async function get<T>(path: string, schema: Schema<T>): Promise<T> {
    const response = await fetchImpl(url(path), { ...auth, method: 'GET' });
    return parse(response, schema, path);
  }

  async function post<T>(path: string, body: unknown, schema: Schema<T>): Promise<T> {
    const response = await fetchImpl(url(path), {
      ...auth,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return parse(response, schema, path);
  }

  return {
    listProjects: async () => (await get('/api/v1/projects', ProjectListResponseSchema)).projects,
    getProject: (projectId) =>
      get(`/api/v1/projects/${encodeURIComponent(projectId)}`, ProjectDetailResponseSchema),
    getScore: (projectId) =>
      get(`/api/v1/projects/${encodeURIComponent(projectId)}/qa/score`, QaScoreSchema),
    getGaps: (projectId) =>
      get(`/api/v1/projects/${encodeURIComponent(projectId)}/qa/gaps`, QaGapsResponseSchema),
    getHollow: (projectId) =>
      get(`/api/v1/projects/${encodeURIComponent(projectId)}/qa/hollow`, QaHollowResponseSchema),
    getFlaky: (projectId) =>
      get(`/api/v1/projects/${encodeURIComponent(projectId)}/qa/flaky`, QaFlakyResponseSchema),
    getStructure: (projectId) =>
      get(
        `/api/v1/projects/${encodeURIComponent(projectId)}/qa/structure`,
        QaStructureResponseSchema,
      ),
    askCopilot: (projectId, question) =>
      post(
        `/api/v1/projects/${encodeURIComponent(projectId)}/copilot/answer`,
        { question },
        CopilotAnswerSchema,
      ),
    getScan: (projectId, fresh = false) =>
      get(
        `/api/v1/projects/${encodeURIComponent(projectId)}/scan${fresh ? '?fresh=1' : ''}`,
        RepoScanSchema,
      ),
    getCampaignPlan: (projectId, preset) =>
      get(
        `/api/v1/projects/${encodeURIComponent(projectId)}/campaigns/plan?preset=${encodeURIComponent(preset)}`,
        CampaignPlanPreviewSchema,
      ),
    startCampaign: (projectId, body) =>
      post(`/api/v1/projects/${encodeURIComponent(projectId)}/campaigns`, body, CampaignSchema),
    getCampaign: (projectId, campaignId) =>
      get(
        `/api/v1/projects/${encodeURIComponent(projectId)}/campaigns/${encodeURIComponent(campaignId)}`,
        CampaignSchema,
      ),
    getCampaignById: (campaignId) =>
      get(`/api/v1/campaigns/${encodeURIComponent(campaignId)}`, CampaignSchema),
    getBranchVerdict: (branch, commit, repoPath) => {
      const query = new URLSearchParams({ branch, commit });
      if (repoPath !== undefined) query.set('repoPath', repoPath);
      return get(`/api/v1/branch-verdict?${query.toString()}`, BranchVerdictPortfolioSchema);
    },
    listCampaigns: (projectId, limit = 20) =>
      get(
        `/api/v1/projects/${encodeURIComponent(projectId)}/campaigns?limit=${String(limit)}`,
        CampaignPageSchema,
      ),
    getTrend: (days, projectId) =>
      get(
        `/api/v1/dashboard/analytics/trend?days=${String(Math.trunc(days))}${projectId === undefined ? '' : `&projectId=${encodeURIComponent(projectId)}`}`,
        AnalyticsTrendSchema,
      ),
    getInsights: (days, projectId) =>
      get(
        `/api/v1/dashboard/insights?days=${String(Math.trunc(days))}${projectId === undefined ? '' : `&projectId=${encodeURIComponent(projectId)}`}`,
        QaInsightsSchema,
      ),
    getHistory: (projectId, days) =>
      get(
        `/api/v1/projects/${encodeURIComponent(projectId)}/history?days=${String(Math.trunc(days))}`,
        ProjectHistorySchema,
      ),
    getReadiness: (projectId, days = 7) =>
      get(
        `/api/v1/projects/${encodeURIComponent(projectId)}/readiness?days=${String(Math.trunc(days))}`,
        ReleaseReadinessCardSchema,
      ),
    // **A command id, never an executable.** The body has no field that could carry
    // an argv, so the client cannot start a command the profile does not declare.
    startRun: (projectId, commandId, idempotencyKey) =>
      post(
        `/api/v1/projects/${encodeURIComponent(projectId)}/run.start`,
        { commandId, idempotencyKey },
        z.object({ runId: z.string().min(1), jobId: z.string().min(1), phase: z.string().min(1) }),
      ),
    clusterIssues: (projectId, signatures) => {
      const query = new URLSearchParams(signatures.map((signature) => ['signature', signature]));
      return get(
        `/api/v1/projects/${encodeURIComponent(projectId)}/cluster-issues?${query.toString()}`,
        z.object({ issues: z.record(z.string(), IssueLinkSchema) }),
      ).then((answer) => answer.issues);
    },
    openClusterIssue: (body) =>
      post('/api/v1/dashboard/failure-clusters/issue', body, IssueLinkSchema),
    listSignoffs: async (projectId) =>
      (
        await get(
          `/api/v1/projects/${encodeURIComponent(projectId)}/signoffs`,
          ReleaseSignoffListSchema,
        )
      ).signoffs,
    signOff: (projectId, body) =>
      post(
        `/api/v1/projects/${encodeURIComponent(projectId)}/signoffs`,
        body,
        ReleaseSignoffSchema,
      ),
  };
}

/** Exported so the health client parses and describes failures the same way, not a second way. */
export async function parse<T>(response: Response, schema: Schema<T>, path: string): Promise<T> {
  // A response that is not JSON at all — a proxy's HTML error page, a login
  // redirect — must not throw here. `parse` would then raise a `SyntaxError` whose
  // message is about the body rather than about the request, and a screen would
  // show that instead of anything actionable.
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new QaApiError(response.status, describeError(body, response));
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new QaApiError(
      response.status,
      `Response from ${path} did not match the expected shape: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ')}`,
    );
  }
  return parsed.data;
}

/**
 * The server's own sentence, rather than its JSON.
 *
 * The API's error body is `{ error: { code, message } }`, and stringifying that
 * whole object renders `{"code":"NOT_FOUND","message":"No such project"}` at a
 * reader — raw JSON where a sentence belongs. `message` is what the boundary
 * already wrote for a human, so it is what a screen shows.
 */
function errorField(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || !('error' in body)) return undefined;
  return (body as { error: unknown }).error;
}

function errorMessage(error: unknown): string | null {
  if (typeof error === 'string' && error.length > 0) return error;
  if (typeof error !== 'object' || error === null) return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.length > 0 ? message : null;
}

function describeError(body: unknown, response: Response): string {
  const message = errorMessage(errorField(body));
  // A body that is not the API's error shape at all: the status line is still
  // true, and a reader is better served by it than by `undefined`.
  return message ?? `HTTP ${String(response.status)}`;
}

/**
 * The release verdict, read once for every screen that states one (Home's hero, the Runs
 * status band): the chosen project's, else the first registered one's, over seven days.
 * Runs used to judge "the newest run on each branch" on its own and said Green beside Home's
 * No-go; a second reading of the same question is how two screens come to disagree.
 */
export async function releaseReadiness(
  qa: Pick<QaClient, 'listProjects' | 'getReadiness'>,
  projectId: string | undefined,
): Promise<ReleaseReadinessCard> {
  const id = projectId ?? (await qa.listProjects())[0]?.id;
  if (id === undefined) throw new Error('not found');
  return qa.getReadiness(id, 7);
}
