import { describe, expect, it } from 'vitest';
import type { ProducerContext } from '../adapter.js';
import { locustCsvAdapter } from './locust-csv.js';

const context: ProducerContext = {
  workspaceId: 'ws-1',
  runId: 'run-1',
  projectId: 'project-1',
  sourceUri: 'locust_stats.csv',
  sourceDigest: 'f'.repeat(64),
  producerVersion: '2.32.5',
  adapterVersion: '1',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:10.000Z',
};

const HEADER =
  'Type,Name,Request Count,Failure Count,Median Response Time,Average Response Time,Min Response Time,Max Response Time,Average Content Size,Requests/s,Failures/s';

function csv(rows: readonly string[]): Uint8Array {
  return new TextEncoder().encode([HEADER, ...rows].join('\n'));
}

const parse = (bytes: Uint8Array) => locustCsvAdapter.parse(bytes, context);

describe('Locust CSV on the test door', () => {
  it('aggregates one row per request name and fails on a failed row', () => {
    const parsed = parse(
      csv([
        'GET,/index.html,10,0,20,25,10,40,100,5.0,0.0',
        'GET,/missing,2,2,30,35,20,50,90,1.0,1.0',
        ',Aggregated,12,2,21,27,10,50,95,6.0,1.0',
      ]),
    );
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts.map((attempt) => attempt.testId)).toEqual([
      'locust./index.html',
      'locust./missing',
    ]);
    expect(parsed.attempts[0]?.status).toBe('passed');
    expect(parsed.attempts[0]?.durationMs).toBe(25);
    expect(parsed.attempts[1]?.status).toBe('failed');
  });

  it('reads a quoted name that contains a comma', () => {
    const parsed = parse(csv(['GET,"/items?q=a,b",3,0,10,12,8,20,10,1.0,0.0']));
    expect(parsed.attempts[0]?.testId).toBe('locust./items?q=a,b');
  });

  it('reports a clean run as passed', () => {
    const parsed = parse(csv(['GET,/index.html,5,0,10,12,8,20,10,1.0,0.0']));
    expect(parsed.status).toBe('passed');
  });

  it('refuses a file with no request row', () => {
    expect(() => parse(csv([]))).toThrow(/locust/iu);
    expect(() => parse(csv([',Aggregated,0,0,0,0,0,0,0,0.0,0.0']))).toThrow(/locust/iu);
  });
});
