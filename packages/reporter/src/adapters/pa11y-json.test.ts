import { describe, expect, it } from 'vitest';
import type { ProducerContext } from '../adapter.js';
import { pa11yJsonAdapter } from './pa11y-json.js';

const context: ProducerContext = {
  workspaceId: 'ws-1',
  runId: 'run-1',
  projectId: 'project-1',
  sourceUri: 'pa11y.json',
  sourceDigest: 'b'.repeat(64),
  producerVersion: '8.0.0',
  adapterVersion: '1',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:10.000Z',
};

function issue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    code: 'WCAG2AA.Principle1.Guideline1_1.1_1_1.H37',
    context: '<img src="x.png">',
    message: 'Img element is the only content of the link and has no alt text.',
    selector: 'html > body > a > img',
    type: 'error',
    typeCode: 1,
    runner: 'htmlcs',
    ...overrides,
  };
}

function report(issues: readonly unknown[], pageUrl = 'http://127.0.0.1:8080/index.html') {
  return new TextEncoder().encode(JSON.stringify([{ documentTitle: 'Lupin', pageUrl, issues }]));
}

const parse = (bytes: Uint8Array) => pa11yJsonAdapter.parse(bytes, context);

describe('Pa11y results on the test door', () => {
  it('maps an error issue to a failed attempt named code @ path', () => {
    const parsed = parse(report([issue()]));
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts[0]?.testId).toBe(
      'pa11y.WCAG2AA.Principle1.Guideline1_1.1_1_1.H37@index.html',
    );
    expect(parsed.attempts[0]?.specPath).toBe('index.html');
    expect(parsed.attempts[0]?.status).toBe('failed');
    expect(parsed.attempts[0]?.error?.message).toContain('img');
  });

  it('records a warning without failing the run', () => {
    const parsed = parse(report([issue({ type: 'warning', typeCode: 2 })]));
    expect(parsed.attempts[0]?.status).toBe('unknown');
    expect(parsed.status).toBe('unknown');
  });

  it('reports an accessible page as a pass', () => {
    const parsed = parse(report([]));
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts[0]?.testId).toBe('pa11y.clean@index.html');
  });

  it('reads the empty array Pa11y writes for a run with no issues as a clean scan', () => {
    const parsed = parse(new TextEncoder().encode('[]'));
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts).toHaveLength(1);
    expect(parsed.attempts[0]?.testId).toBe('pa11y.scan');
  });

  it('numbers repeated issue codes on one page', () => {
    const parsed = parse(report([issue(), issue()]));
    expect(parsed.attempts.map((attempt) => attempt.index)).toEqual([1, 2]);
  });

  it('refuses a document that is not Pa11y JSON', () => {
    expect(() => parse(new TextEncoder().encode('{"issues":[]}'))).toThrow(/pa11y/iu);
    expect(() => parse(new TextEncoder().encode('not json'))).toThrow();
  });
});
