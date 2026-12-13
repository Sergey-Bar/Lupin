import { describe, expect, it } from 'vitest';
import { run } from './cli.js';
import { EXIT } from './errors.js';

const ENV = {
  LUPIN_URL: 'http://127.0.0.1:3000',
  LUPIN_TOKEN: 'lup_test_token',
  LUPIN_PROJECT: '11111111-1111-4111-8111-111111111111',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function harness(body: unknown) {
  const out: string[] = [];
  const err: string[] = [];
  const fetched: string[] = [];
  const io = {
    env: ENV,
    cwd: '.',
    fetch: (async (url: URL) => {
      fetched.push(`${url.pathname}${url.search}`);
      return json(body);
    }) as unknown as typeof fetch,
    now: () => new Date('2026-12-12T00:00:00Z'),
    out: (line: string) => out.push(line),
    err: (line: string) => err.push(line),
  };
  return { io, out, err, fetched };
}

const ANSWER = {
  window: '7d',
  composite: 72.5,
  confidence: 0.8,
  delta: 1.2,
  dimensions: [
    { dimension: 'stability', label: 'Stability', score: 88.5, status: 'measured', delta: 2 },
    { dimension: 'speed', label: 'Speed', score: 71, status: 'partial', delta: null },
    { dimension: 'confidence', label: 'Confidence', score: 60, status: 'partial', delta: -1 },
    { dimension: 'security', label: 'Security', score: null, status: 'unknown', delta: null },
    { dimension: 'cleanliness', label: 'Cleanliness', score: null, status: 'unknown', delta: null },
    { dimension: 'delivery', label: 'Delivery', score: null, status: 'unknown', delta: null },
  ],
  drivers: [
    { dimension: 'stability', label: 'Pass rate', contribution: 4.6, direction: 'up', score: 93 },
    {
      dimension: 'security',
      label: 'Open critical findings',
      contribution: -1.9,
      direction: 'down',
      score: 20,
    },
  ],
  suggestedAction: {
    dimension: 'security',
    key: 'security.openCritical',
    label: 'Open critical findings',
    contribution: 5.1,
    direction: 'up',
    score: 20,
    action: 'Improve open critical findings',
  },
  unavailable: ['security', 'cleanliness', 'delivery'],
};

describe('lupin quality', () => {
  it('prints the composite, all six dimensions and what was not measured', async () => {
    const { io, out } = harness(ANSWER);
    expect(await run(['quality'], io)).toBe(EXIT.ok);
    const text = out.join('\n');
    expect(text).toContain('Quality Index (7d): 72.5 / 100');
    expect(text).toContain('Stability');
    expect(text).toContain('unknown');
    expect(text).toContain('Not measured on this install: security, cleanliness, delivery');
    expect(text).toContain('Improve open critical findings');
  });

  it('prints the API answer verbatim with --json', async () => {
    const { io, out } = harness(ANSWER);
    expect(await run(['quality', '--json'], io)).toBe(EXIT.ok);
    expect(JSON.parse(out.join('\n'))).toEqual(ANSWER);
  });

  it('asks for the 30-day window and the project from --project', async () => {
    const { io, fetched } = harness(ANSWER);
    expect(
      await run(
        ['quality', '--window', '30d', '--project', '99999999-9999-4999-8999-999999999999'],
        io,
      ),
    ).toBe(EXIT.ok);
    expect(fetched[0]).toBe(
      '/api/v1/quality/index?projectId=99999999-9999-4999-8999-999999999999&days=30',
    );
  });

  it('refuses the release window it cannot compute rather than answering 7d', async () => {
    const { io, err } = harness(ANSWER);
    expect(await run(['quality', '--window', 'release'], io)).toBe(EXIT.usage);
    expect(err.join('\n')).toMatch(/release/iu);
  });

  it('prints the shell of an answer with no lists and no action, without inventing one', async () => {
    const { io, out } = harness({ window: '7d', composite: 1, confidence: 1 });
    expect(await run(['quality'], io)).toBe(EXIT.ok);
    const text = out.join('\n');
    expect(text).toContain('Quality Index (7d): 1.0 / 100');
    expect(text).not.toContain('Drivers:');
    expect(text).toContain('Next: no action has a measurable expected gain');
    expect(text).not.toContain('Not measured on this install');
  });

  it('refuses an install that answers with no quality index', async () => {
    const { io, err } = harness(null);
    expect(await run(['quality'], io)).toBe(EXIT.usage);
    expect(err.join('\n')).toMatch(/no quality index/iu);
  });

  it('prints an unknown composite as a dash, never as zero', async () => {
    const { io, out } = harness({
      ...ANSWER,
      composite: null,
      confidence: 0,
      unavailable: ['stability', 'speed', 'confidence', 'security', 'cleanliness', 'delivery'],
    });
    expect(await run(['quality'], io)).toBe(EXIT.ok);
    expect(out.join('\n')).toContain('Quality Index (7d): - / 100');
  });
});
