import { describe, expect, it } from 'vitest';
import type { ProducerContext } from '../adapter.js';
import { artilleryJsonAdapter } from './artillery-json.js';

const context: ProducerContext = {
  workspaceId: 'ws-1',
  runId: 'run-1',
  projectId: 'project-1',
  sourceUri: 'artillery.json',
  sourceDigest: 'e'.repeat(64),
  producerVersion: '2.0.26',
  adapterVersion: '1',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:10.000Z',
};

function report(
  counters: Record<string, number>,
  responseTime: Record<string, number> = { p95: 120 },
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      aggregate: {
        counters,
        summaries: { 'http.response_time': responseTime },
        rates: {},
        histograms: {},
      },
    }),
  );
}

const parse = (bytes: Uint8Array) => artilleryJsonAdapter.parse(bytes, context);

describe('Artillery report on the test door', () => {
  it('reports an aggregate with no failures as passed', () => {
    const parsed = parse(report({ 'http.requests': 5, 'http.codes.200': 5 }));
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts[0]?.testId).toBe('artillery.run');
    expect(parsed.attempts[0]?.durationMs).toBe(120);
  });

  it('fails the run on an error counter', () => {
    const parsed = parse(report({ 'http.requests': 5, 'errors.ETIMEDOUT': 1 }));
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts[0]?.error?.message).toContain('errors.ETIMEDOUT');
  });

  it('fails the run on a 5xx response', () => {
    const parsed = parse(report({ 'http.codes.200': 4, 'http.codes.500': 1 }));
    expect(parsed.status).toBe('failed');
  });

  it('refuses a document that is not an Artillery report', () => {
    expect(() => parse(new TextEncoder().encode('{"counters":{}}'))).toThrow(/artillery/iu);
    expect(() => parse(new TextEncoder().encode('not json'))).toThrow();
  });

  it('reads the aggregate Artillery 1.x writes', () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({
        aggregate: {
          requestsCompleted: 2,
          latency: { p95: 57 },
          errors: {},
          codes: { '200': 2 },
          counters: {},
        },
      }),
    );
    const parsed = parse(bytes);
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts[0]?.durationMs).toBe(57);
    expect(parsed.attempts[0]?.title).toContain('2 requests');
  });

  it('fails on an error in the Artillery 1.x errors object', () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({
        aggregate: {
          requestsCompleted: 1,
          latency: { p95: 10 },
          errors: { ETIMEDOUT: 1 },
          codes: {},
        },
      }),
    );
    expect(parse(bytes).status).toBe('failed');
  });
});
