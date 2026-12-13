import { describe, expect, it } from 'vitest';
import type { ProducerContext } from '../adapter.js';
import { jmeterXmlAdapter } from './jmeter-xml.js';

const context: ProducerContext = {
  workspaceId: 'ws-1',
  runId: 'run-1',
  projectId: 'project-1',
  sourceUri: 'jmeter.jtl',
  sourceDigest: 'd'.repeat(64),
  producerVersion: '5.5',
  adapterVersion: '1',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:10.000Z',
};

function jtl(samples: readonly string[]): Uint8Array {
  return new TextEncoder().encode(
    `<?xml version="1.0" encoding="UTF-8"?>
<testResults version="1.2">
${samples.join('\n')}
</testResults>`,
  );
}

function sample(attributes: Record<string, string>): string {
  const attrs = Object.entries(attributes)
    .map(([key, value]) => `${key}="${value}"`)
    .join(' ');
  return `  <sample ${attrs}/>`;
}

const parse = (bytes: Uint8Array) => jmeterXmlAdapter.parse(bytes, context);

describe('JMeter JTL on the test door', () => {
  it('aggregates samples by label and fails on a failed sample', () => {
    const parsed = parse(
      jtl([
        sample({ lb: 'checkout', s: 'true', t: '100', rc: '200' }),
        sample({ lb: 'checkout', s: 'false', t: '300', rc: '500', rm: 'Server Error' }),
      ]),
    );
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts).toHaveLength(1);
    expect(parsed.attempts[0]?.testId).toBe('jmeter.checkout');
    expect(parsed.attempts[0]?.status).toBe('failed');
    expect(parsed.attempts[0]?.durationMs).toBe(200);
    expect(parsed.attempts[0]?.error?.message).toContain('500');
  });

  it('reports a clean plan as passed with one attempt per label', () => {
    const parsed = parse(
      jtl([
        sample({ lb: 'home', s: 'true', t: '20', rc: '200' }),
        sample({ lb: 'search', s: 'true', t: '40', rc: '200' }),
      ]),
    );
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts.map((attempt) => attempt.testId)).toEqual([
      'jmeter.home',
      'jmeter.search',
    ]);
    expect(parsed.attempts[1]?.durationMs).toBe(40);
  });

  it('reads httpSample elements too', () => {
    const bytes = new TextEncoder().encode(
      '<testResults version="1.2"><httpSample lb="api" s="true" t="12" rc="200"/></testResults>',
    );
    expect(parse(bytes).attempts[0]?.testId).toBe('jmeter.api');
  });

  it('refuses a results file with no sample', () => {
    expect(() => parse(jtl([]))).toThrow(/jmeter/iu);
  });
});
