import { describe, expect, it } from 'vitest';
import type { ProducerContext } from '../adapter.js';
import { axeJsonAdapter } from './axe-json.js';

const context: ProducerContext = {
  workspaceId: 'ws-1',
  runId: 'run-1',
  projectId: 'project-1',
  sourceUri: 'axe.json',
  sourceDigest: 'a'.repeat(64),
  producerVersion: '4.10.2',
  adapterVersion: '1',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:10.000Z',
};

interface Violation {
  id?: string;
  impact?: string;
  help?: string;
  nodes?: number;
}

function violation(overrides: Violation = {}): Record<string, unknown> {
  return {
    id: overrides.id ?? 'image-alt',
    impact: overrides.impact ?? 'critical',
    help: overrides.help ?? 'Images must have alternate text',
    description: 'a description',
    helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
    nodes: Array.from({ length: overrides.nodes ?? 1 }, () => ({ target: ['img'] })),
  };
}

function report(
  violations: readonly unknown[],
  url = 'http://127.0.0.1:8080/index.html',
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify([{ url, violations, passes: [], incomplete: [], inapplicable: [] }]),
  );
}

const parse = (bytes: Uint8Array) => axeJsonAdapter.parse(bytes, context);

describe('axe-core results on the test door', () => {
  it('maps a critical violation to a failed attempt named id @ path', () => {
    const parsed = parse(report([violation()]));
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts[0]?.testId).toBe('axe.image-alt@index.html');
    expect(parsed.attempts[0]?.specPath).toBe('index.html');
    expect(parsed.attempts[0]?.status).toBe('failed');
    expect(parsed.attempts[0]?.title).toContain('image-alt');
  });

  it('records a moderate violation without failing the run', () => {
    const parsed = parse(report([violation({ impact: 'moderate' })]));
    expect(parsed.attempts[0]?.status).toBe('unknown');
    expect(parsed.status).toBe('unknown');
  });

  it('reports an accessible page as a pass', () => {
    const parsed = parse(report([]));
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts[0]?.testId).toBe('axe.clean@index.html');
  });

  it('reads one attempt per violation and numbers repeated ids on one page', () => {
    const parsed = parse(report([violation({ id: 'label' }), violation({ id: 'label' })]));
    expect(parsed.attempts.map((attempt) => attempt.index)).toEqual([1, 2]);
  });

  it('reads every page in a multi-page report', () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify([
        { url: 'http://127.0.0.1:8080/index.html', violations: [violation()] },
        { url: 'http://127.0.0.1:8080/about.html', violations: [] },
      ]),
    );
    const parsed = axeJsonAdapter.parse(bytes, context);
    expect(parsed.attempts.map((attempt) => attempt.specPath)).toEqual([
      'index.html',
      'about.html',
    ]);
    expect(parsed.status).toBe('failed');
  });

  it('refuses a document with no scanned page', () => {
    expect(() => parse(new TextEncoder().encode('[]'))).toThrow(/axe/iu);
  });

  it('refuses a document that is not axe results', () => {
    expect(() => parse(new TextEncoder().encode('{"violations":[]}'))).toThrow(/axe/iu);
    expect(() => parse(new TextEncoder().encode('not json'))).toThrow();
  });
});
