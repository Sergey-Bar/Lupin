import { describe, expect, it } from 'vitest';
import type { ProducerContext } from '../adapter.js';
import { backstopJsonAdapter } from './backstop-json.js';

const context: ProducerContext = {
  workspaceId: 'ws-1',
  runId: 'run-1',
  projectId: 'project-1',
  sourceUri: 'backstop.json',
  sourceDigest: '1'.repeat(64),
  producerVersion: '6.3.25',
  adapterVersion: '1',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:10.000Z',
};

function test(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    pair: {
      fileName: 'lupin_index_0_document_0_desktop.png',
      label: 'index',
      url: 'http://127.0.0.1:8080/index.html',
      selector: 'document',
      viewportLabel: 'desktop',
      diff: { misMatchPercentage: '0.00' },
    },
    status: 'pass',
    ...overrides,
  };
}

function report(tests: readonly unknown[]): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ testSuite: 'BackstopJS', tests, id: 'lupin' }));
}

const parse = (bytes: Uint8Array) => backstopJsonAdapter.parse(bytes, context);

describe('BackstopJS JSON on the test door', () => {
  it('maps a passing comparison to a passed attempt', () => {
    const parsed = parse(report([test()]));
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts[0]?.testId).toBe('backstop.lupin_index_0_document_0_desktop.png');
    expect(parsed.attempts[0]?.title).toContain('index');
  });

  it('fails the run on a failed comparison and carries the mismatch', () => {
    const failing = test({
      status: 'fail',
      pair: {
        ...(test()['pair'] as Record<string, unknown>),
        diff: { misMatchPercentage: '12.50' },
      },
    });
    const parsed = parse(report([failing]));
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts[0]?.error?.message).toContain('12.50');
  });

  it('records an unknown status as unknown rather than a pass', () => {
    expect(parse(report([test({ status: 'thrown' })])).attempts[0]?.status).toBe('unknown');
  });

  it('refuses a document with no comparison', () => {
    expect(() => parse(new TextEncoder().encode('{"tests":[]}'))).toThrow(/backstop/iu);
    expect(() => parse(new TextEncoder().encode('not json'))).toThrow();
  });
});
