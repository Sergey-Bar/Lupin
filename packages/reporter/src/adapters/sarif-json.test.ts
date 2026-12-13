import { describe, expect, it } from 'vitest';
import type { ProducerContext } from '../adapter.js';
import { sarifJsonAdapter } from './sarif-json.js';

const context: ProducerContext = {
  workspaceId: 'ws-1',
  runId: 'run-1',
  projectId: 'project-1',
  sourceUri: 'semgrep.sarif',
  sourceDigest: 'c'.repeat(64),
  producerVersion: '1.178.0',
  adapterVersion: '1',
  startedAt: '2026-12-12T10:00:00.000Z',
  finishedAt: '2026-12-12T10:00:10.000Z',
};

interface ResultOverrides {
  ruleId?: string;
  level?: string;
  uri?: string;
  line?: number;
  message?: string;
}

function result(overrides: ResultOverrides = {}): Record<string, unknown> {
  return {
    ruleId: overrides.ruleId ?? 'javascript.lang.security.audit',
    level: overrides.level ?? 'error',
    message: { text: overrides.message ?? 'a finding' },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: overrides.uri ?? 'src/app.ts' },
          region: { startLine: overrides.line ?? 3 },
        },
      },
    ],
  };
}

function report(
  results: readonly unknown[],
  options: { executionSuccessful?: boolean; tool?: string } = {},
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      version: '2.1.0',
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      runs: [
        {
          tool: { driver: { name: options.tool ?? 'Semgrep', rules: [] } },
          ...(options.executionSuccessful === undefined
            ? {}
            : { invocations: [{ executionSuccessful: options.executionSuccessful }] }),
          results,
        },
      ],
    }),
  );
}

const parse = (bytes: Uint8Array) => sarifJsonAdapter.parse(bytes, context);

describe('SARIF as a test-door result', () => {
  it('maps an error result to a failed attempt named rule @ uri', () => {
    const parsed = parse(report([result()]));
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts[0]?.testId).toBe('semgrep.javascript.lang.security.audit@src/app.ts');
    expect(parsed.attempts[0]?.specPath).toBe('src/app.ts');
    expect(parsed.attempts[0]?.title).toContain('javascript.lang.security.audit');
    expect(parsed.attempts[0]?.status).toBe('failed');
  });

  it('records a warning without failing the run', () => {
    const parsed = parse(report([result({ level: 'warning' })]));
    expect(parsed.attempts[0]?.status).toBe('unknown');
    expect(parsed.status).toBe('unknown');
  });

  it('reports a scan with no findings as a pass', () => {
    const parsed = parse(report([]));
    expect(parsed.status).toBe('passed');
    expect(parsed.attempts).toHaveLength(1);
    expect(parsed.attempts[0]?.testId).toBe('sarif.scan');
  });

  it('reduces an absolute uri a container writes to its relative form', () => {
    const parsed = parse(report([result({ uri: '/work/src/app.ts' })]));
    expect(parsed.attempts[0]?.specPath).toBe('app.ts');
  });

  it('numbers two results that share a rule and a uri', () => {
    const parsed = parse(report([result({ line: 3 }), result({ line: 9 })]));
    expect(parsed.attempts.map((attempt) => attempt.index)).toEqual([1, 2]);
  });

  it('refuses a document the scanner marked as not executed', () => {
    expect(() => parse(report([], { executionSuccessful: false }))).toThrow(/execut/iu);
  });

  it('trusts results even when the producer sets executionSuccessful false', () => {
    // Nuclei writes `false` on a successful scan that produced findings; a result is proof
    // the tool ran, and refusing the document would discard the evidence it just wrote.
    const parsed = parse(report([result()], { executionSuccessful: false }));
    expect(parsed.status).toBe('failed');
    expect(parsed.attempts).toHaveLength(1);
  });

  it('refuses a document that is not SARIF', () => {
    expect(() => parse(new TextEncoder().encode('{"runs": "no"}'))).toThrow(/sarif/iu);
    expect(() => parse(new TextEncoder().encode('not json'))).toThrow();
  });
});
