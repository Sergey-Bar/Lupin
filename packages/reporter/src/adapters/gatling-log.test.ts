import { describe, expect, it } from 'vitest';
import type { ProducerContext } from '../adapter.js';
import { gatlingLogAdapter } from './gatling-log.js';

const context: ProducerContext = {
  workspaceId: 'ws-1',
  runId: 'run-1',
  projectId: 'project-1',
  sourceUri: 'simulation.log',
  sourceDigest: '2'.repeat(64),
  producerVersion: '3.10.5',
  adapterVersion: '1',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:10.000Z',
};

function log(lines: readonly string[]): Uint8Array {
  return new TextEncoder().encode(
    ['RUN\tfixture.IndexSimulation\tindexsimulation\t1\t \t3.10.5', ...lines].join('\n'),
  );
}

const parse = (bytes: Uint8Array) => gatlingLogAdapter.parse(bytes, context);

describe('Gatling simulation.log on the test door', () => {
  it('aggregates requests by name and fails on a KO', () => {
    const parsed = parse(
      log([
        'REQUEST\t\tindex\t1000\t1050\tOK\t',
        'REQUEST\t\tindex\t1100\t1200\tKO\tstatus.find.in(200,304)',
      ]),
    );
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts).toHaveLength(1);
    expect(parsed.attempts[0]?.testId).toBe('gatling.index');
    expect(parsed.attempts[0]?.durationMs).toBe(75);
    expect(parsed.attempts[0]?.error?.message).toContain('200,304');
  });

  it('reports a clean run as passed', () => {
    const parsed = parse(log(['REQUEST\t\tindex\t1000\t1050\tOK\t']));
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts[0]?.durationMs).toBe(50);
  });

  it('refuses a log with no request', () => {
    expect(() => parse(log([]))).toThrow(/gatling/iu);
    expect(() => parse(new TextEncoder().encode('not a gatling log'))).toThrow(/gatling/iu);
  });
});
