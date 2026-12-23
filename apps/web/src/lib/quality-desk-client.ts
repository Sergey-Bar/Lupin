import {
  CaseDetailSchema,
  CasesResponseSchema,
  ExploratoryResponseSchema,
  PlansResponseSchema,
  RequirementsResponseSchema,
  TraceabilitySchema,
  PlanDetailSchema,
  ManualRunViewSchema,
  ManualResultViewSchema,
  type PlanDetail,
  type ManualRunView,
  type ManualResultView,
  type CaseDetail,
  type CasesResponse,
  type ExploratoryResponse,
  type PlansResponse,
  type RequirementsResponse,
  type Traceability,
} from '@lupin/shared-contracts';
import { parse } from './qa-client.js';

/**
 * The Quality Desk, in one read: cases, plans, requirements, exploratory sessions and the
 * traceability matrix that joins them.
 *
 * Five requests rather than one endpoint because each is a list a person may open on its own;
 * the page issues them together and shows one screen. Every response is parsed against the
 * contract, so a field the server stopped sending is a visible error rather than `undefined`
 * in a table cell.
 */
export interface QualityDeskData {
  cases: CasesResponse['cases'];
  plans: PlansResponse['plans'];
  requirements: RequirementsResponse['requirements'];
  sessions: ExploratoryResponse['sessions'];
  traceability: Traceability;
}

const request = (path: string, fetcher: typeof fetch): Promise<Response> =>
  fetcher(path, { credentials: 'same-origin' });

export async function getQualityDesk(fetcher: typeof fetch = fetch): Promise<QualityDeskData> {
  const [
    casesResponse,
    plansResponse,
    requirementsResponse,
    sessionsResponse,
    traceabilityResponse,
  ] = await Promise.all([
    request('/api/v1/cases', fetcher),
    request('/api/v1/plans', fetcher),
    request('/api/v1/requirements', fetcher),
    request('/api/v1/exploratory', fetcher),
    request('/api/v1/traceability', fetcher),
  ]);
  const [cases, plans, requirements, sessions, traceability] = await Promise.all([
    parse(casesResponse, CasesResponseSchema, '/api/v1/cases'),
    parse(plansResponse, PlansResponseSchema, '/api/v1/plans'),
    parse(requirementsResponse, RequirementsResponseSchema, '/api/v1/requirements'),
    parse(sessionsResponse, ExploratoryResponseSchema, '/api/v1/exploratory'),
    parse(traceabilityResponse, TraceabilitySchema, '/api/v1/traceability'),
  ]);
  return {
    cases: cases.cases,
    plans: plans.plans,
    requirements: requirements.requirements,
    sessions: sessions.sessions,
    traceability,
  };
}

/** One manual case, its append-only history and the automated tests it is linked to. */
export async function getCaseDetail(
  caseId: string,
  fetcher: typeof fetch = fetch,
): Promise<CaseDetail> {
  const path = `/api/v1/cases/${encodeURIComponent(caseId)}`;
  return parse(await request(path, fetcher), CaseDetailSchema, path);
}

/** The plan and the cases it runs. */
export async function getPlan(planId: string, fetcher: typeof fetch = fetch): Promise<PlanDetail> {
  const path = `/api/v1/plans/${encodeURIComponent(planId)}`;
  return parse(await request(path, fetcher), PlanDetailSchema, path);
}

const send = (
  path: string,
  method: 'POST' | 'PATCH',
  body: unknown,
  fetcher: typeof fetch,
): Promise<Response> =>
  fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Start a manual run of a plan; the date and the author are the server's. */
export async function startManualRun(
  planId: string,
  fetcher: typeof fetch = fetch,
): Promise<ManualRunView> {
  return parse(
    await send('/api/v1/manual-runs', 'POST', { planId }, fetcher),
    ManualRunViewSchema,
    '/api/v1/manual-runs',
  );
}

/** Record one case's outcome in a run; recording it again updates the same result row. */
export async function recordManualResult(
  runId: string,
  caseId: string,
  status: 'passed' | 'failed' | 'blocked' | 'skipped',
  fetcher: typeof fetch = fetch,
): Promise<ManualResultView> {
  const path = `/api/v1/manual-runs/${encodeURIComponent(runId)}/results`;
  return parse(await send(path, 'POST', { caseId, status }, fetcher), ManualResultViewSchema, path);
}
