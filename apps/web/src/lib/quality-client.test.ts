import { describe, expect, it, vi } from 'vitest';
import type { QualityIndex, QualityIndexHistory, QualityPortfolio } from '@lupin/shared-contracts';
import { getQualityIndex, getQualityIndexHistory, getQualityPortfolio } from './quality-client.js';

const INDEX: QualityIndex = {
  window: '7d',
  composite: 72.5,
  confidence: 0.8,
  delta: null,
  dimensions: [
    {
      dimension: 'stability',
      label: 'Stability',
      weight: 25,
      score: 88.5,
      confidence: 1,
      status: 'measured',
      delta: null,
      readings: [],
    },
    {
      dimension: 'speed',
      label: 'Speed',
      weight: 15,
      score: 71,
      confidence: 1,
      status: 'measured',
      delta: null,
      readings: [],
    },
    {
      dimension: 'confidence',
      label: 'Confidence',
      weight: 20,
      score: 60,
      confidence: 1,
      status: 'measured',
      delta: null,
      readings: [],
    },
    {
      dimension: 'security',
      label: 'Security',
      weight: 15,
      score: null,
      confidence: 0,
      status: 'unknown',
      delta: null,
      readings: [],
    },
    {
      dimension: 'cleanliness',
      label: 'Cleanliness',
      weight: 10,
      score: null,
      confidence: 0,
      status: 'unknown',
      delta: null,
      readings: [],
    },
    {
      dimension: 'delivery',
      label: 'Delivery',
      weight: 15,
      score: null,
      confidence: 0,
      status: 'unknown',
      delta: null,
      readings: [],
    },
  ],
  drivers: [],
  suggestedAction: null,
  unavailable: ['security', 'cleanliness', 'delivery'],
};

const HISTORY: QualityIndexHistory = {
  points: [{ day: '2026-12-01', window: '7d', composite: 70, confidence: 1 }],
};

const PORTFOLIO: QualityPortfolio = {
  window: '7d',
  projects: [],
  best: null,
  worst: null,
};

function stubJson(body: unknown) {
  return vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
}

describe('the quality client', () => {
  it('asks for the index of the encoded project and the truncated window', async () => {
    const fetcher = stubJson(INDEX);
    await expect(getQualityIndex('p 1', 7.9, fetcher)).resolves.toEqual(INDEX);
    const [path, init] = fetcher.mock.calls[0] ?? [];
    expect(path).toBe('/api/v1/quality/index?projectId=p%201&days=7');
    expect(init?.credentials).toBe('same-origin');
  });

  it('asks for the history with the window in the query, not in the path', async () => {
    const fetcher = stubJson(HISTORY);
    await expect(getQualityIndexHistory('p-1', 30, '14d', fetcher)).resolves.toEqual(HISTORY);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      '/api/v1/quality/index/history?projectId=p-1&days=30&window=14d',
    );
  });

  it('asks for every project’s composite in the window', async () => {
    const fetcher = stubJson(PORTFOLIO);
    await expect(getQualityPortfolio(7, fetcher)).resolves.toEqual(PORTFOLIO);
    expect(fetcher.mock.calls[0]?.[0]).toBe('/api/v1/quality/portfolio?days=7');
  });
});
