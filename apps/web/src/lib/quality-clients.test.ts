import { describe, expect, it, vi } from 'vitest';
import { QUALITY_DIMENSION_IDS, type QualityIndex } from '@lupin/shared-contracts';
import { getQualityIndex, getQualityIndexHistory, getQualityPortfolio } from './quality-client.js';
import { getSmartTags } from './smart-tags-client.js';
import { getPerformanceTrend } from './performance-client.js';
import { getApiQuality } from './api-quality-client.js';
import { getAccessibility } from './accessibility-client.js';
import { createAlertRule, getAlertEvents, getAlertRules } from './alerts-client.js';
import {
  getCaseDetail,
  getPlan,
  getQualityDesk,
  recordManualResult,
  startManualRun,
} from './quality-desk-client.js';

const CASE_ID = '00000000-0000-4000-8000-0000000000a1';
const PLAN_ID = '00000000-0000-4000-8000-0000000000b1';
const RUN_ID = '00000000-0000-4000-8000-0000000000d1';

const INDEX: QualityIndex = {
  window: '7d',
  composite: null,
  confidence: 0,
  delta: null,
  dimensions: QUALITY_DIMENSION_IDS.map((dimension) => ({
    dimension,
    label: dimension,
    weight: 10,
    score: null,
    confidence: 0,
    status: 'unknown' as const,
    delta: null,
    readings: [],
  })),
  drivers: [],
  suggestedAction: null,
  unavailable: [...QUALITY_DIMENSION_IDS],
};

const RULES = {
  flaky: { enabled: true, thresholds: {} },
  'new-failure': { enabled: true, thresholds: {} },
  'always-failing': { enabled: true, thresholds: {} },
  slow: { enabled: true, thresholds: {} },
  'performance-anomaly': { enabled: true, thresholds: {} },
};

const CASE = {
  id: CASE_ID,
  suiteId: null,
  title: 'A case',
  steps: [],
  expected: null,
  priority: 'medium' as const,
  type: 'functional' as const,
  status: 'active' as const,
  owner: null,
  tags: [],
  customFields: {},
  workflowState: null,
  version: 1,
  deletedAt: null,
};

const EXACT: Record<string, unknown> = {
  '/api/v1/cases': { cases: [CASE] },
  '/api/v1/plans': { plans: [{ id: PLAN_ID, name: 'Plan', release: null, status: 'active' }] },
  '/api/v1/requirements': {
    requirements: [
      {
        id: '00000000-0000-4000-8000-0000000000c1',
        source: 'github',
        externalId: '1',
        title: 'R',
        link: null,
      },
    ],
  },
  '/api/v1/exploratory': { sessions: [] },
  '/api/v1/traceability': {
    requirements: [
      {
        id: '00000000-0000-4000-8000-0000000000c1',
        source: 'github',
        externalId: '1',
        title: 'R',
        link: null,
        cases: [],
      },
    ],
    gaps: {
      requirementsWithoutCases: [],
      casesWithoutRequirement: [],
      casesWithoutResult: [],
    },
  },
  [`/api/v1/cases/${CASE_ID}`]: { case: CASE, history: [], automationLinks: [] },
  [`/api/v1/plans/${PLAN_ID}`]: {
    plan: { id: PLAN_ID, name: 'Plan', release: null, status: 'active' },
    cases: [],
  },
  '/api/v1/manual-runs': { id: RUN_ID, planId: PLAN_ID, name: null, status: 'in_progress' },
  [`/api/v1/manual-runs/${RUN_ID}/results`]: {
    id: '00000000-0000-4000-8000-0000000000e1',
    runId: RUN_ID,
    caseId: CASE_ID,
    status: 'passed',
    notes: null,
    executedAt: '2026-12-13T00:00:00.000Z',
  },
  '/api/v1/alert-rules': {
    id: '00000000-0000-4000-8000-0000000000f1',
    projectId: CASE_ID,
    name: 'alert',
    metric: 'quality.composite',
    comparator: 'above',
    threshold: 70,
    window: '7d',
    enabled: true,
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
  },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const PREFIXES: ReadonlyArray<readonly [string, () => Response]> = [
  ['/api/v1/quality/index/history', () => json({ points: [] })],
  ['/api/v1/quality/index?', () => json(INDEX)],
  [
    '/api/v1/quality/portfolio',
    () => json({ window: '7d', projects: [], best: null, worst: null }),
  ],
  ['/api/v1/tests/performance', () => json({ window: '7d', tests: [] })],
  ['/api/v1/tests/api-quality', () => json({ window: '7d', collections: [] })],
  [
    '/api/v1/tests/accessibility',
    () =>
      json({
        branch: 'main',
        totals: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
        rows: [],
      }),
  ],
  ['/api/v1/tests/smart-tags', () => json({ window: '7d', tests: [], rules: RULES })],
  ['/api/v1/alert-rules?', () => json({ rules: [] })],
  ['/api/v1/alert-events', () => json({ events: [] })],
];

const fetchMock = vi.fn(async (input: string | URL | Request) => {
  const path =
    typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
  const prefix = PREFIXES.find(([value]) => path.startsWith(value));
  if (prefix !== undefined) return prefix[1]();
  const body = EXACT[path];
  return body === undefined ? json({ error: { code: 'NOT_FOUND' } }, 404) : json(body);
});

const fetcher = fetchMock as unknown as typeof fetch;

describe('the quality clients', () => {
  it('reads the index, its history and the portfolio', async () => {
    expect((await getQualityIndex(CASE_ID, 7, fetcher)).window).toBe('7d');
    expect((await getQualityIndexHistory(CASE_ID, 30, '7d', fetcher)).points).toEqual([]);
    expect((await getQualityPortfolio(7, fetcher)).projects).toEqual([]);
  });

  it('reads the smart tags and the whole desk', async () => {
    expect((await getSmartTags(CASE_ID, 7, fetcher)).tests).toEqual([]);
    expect((await getPerformanceTrend(CASE_ID, 7, fetcher)).tests).toEqual([]);
    expect((await getApiQuality(CASE_ID, 7, fetcher)).collections).toEqual([]);
    expect((await getAccessibility(CASE_ID, 'main', fetcher)).rows).toEqual([]);
    expect(await getAlertRules(CASE_ID, fetcher)).toEqual([]);
    expect(await getAlertEvents(CASE_ID, fetcher)).toEqual({ events: [], truncated: false });
    expect(
      (
        await createAlertRule(
          { projectId: CASE_ID, name: 'alert', comparator: 'above', threshold: 70 },
          fetcher,
        )
      ).projectId,
    ).toBe(CASE_ID);
    const desk = await getQualityDesk(fetcher);
    expect(desk.cases).toHaveLength(1);
    expect(desk.plans).toHaveLength(1);
    expect(desk.requirements).toHaveLength(1);
    expect(desk.traceability.requirements).toHaveLength(1);
  });

  it('reads one case and one plan, and writes a run and a result', async () => {
    expect((await getCaseDetail(CASE_ID, fetcher)).case.id).toBe(CASE_ID);
    expect((await getPlan(PLAN_ID, fetcher)).plan.id).toBe(PLAN_ID);
    expect((await startManualRun(PLAN_ID, fetcher)).status).toBe('in_progress');
    expect((await recordManualResult(RUN_ID, CASE_ID, 'passed', fetcher)).status).toBe('passed');
  });

  it('surfaces a refused read as an error rather than an empty page', async () => {
    const refusing = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    await expect(getQualityIndex(CASE_ID, 7, refusing)).rejects.toThrow();
  });
});
