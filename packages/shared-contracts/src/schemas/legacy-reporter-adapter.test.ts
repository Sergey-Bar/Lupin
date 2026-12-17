import { describe, expect, it } from 'vitest';
import {
  legacyReporterAdapter,
  LegacyReporterAdapterContextSchema,
  type LegacyReporterAdapterContext,
  type LegacyReporterEventInput,
} from './legacy-reporter-adapter.js';
import { RunEventEnvelopeSchema } from './execution.js';

const timestamp = '2026-09-25T00:00:00.000Z';
const context = { runId: 'canonical-run-1', sequence: 1, occurredAt: timestamp } as const;

function adapt(
  event: LegacyReporterEventInput,
  overrides: Partial<LegacyReporterAdapterContext> = {},
): ReturnType<typeof legacyReporterAdapter> {
  return legacyReporterAdapter(event, { ...context, ...overrides });
}

describe('legacyReporterAdapter', () => {
  it('maps unversioned run:start and creates stable IDs', () => {
    const event = {
      type: 'run:start',
      runId: 'external-run-1',
      timestamp,
      total: 2,
      branch: 'main',
      commitSha: 'abc123',
    } as const;
    const first = adapt(event);
    const replay = adapt(event, { sequence: 2 });
    expect(first.type).toBe('run.started');
    expect(first.eventId).toBe(replay.eventId);
    expect(first.sequence).toBe(1);
    expect(replay.sequence).toBe(2);
    expect(first.payload).toMatchObject({
      externalId: 'external-run-1',
      phase: 'running',
      outcome: null,
      branch: 'main',
      commit: 'abc123',
      total: 2,
    });
    expect(RunEventEnvelopeSchema.safeParse(first).success).toBe(true);
  });

  it('accepts version 1 and explicit event identity overrides', () => {
    const result = adapt(
      {
        type: 'run:start',
        runId: 'external-run-2',
        version: '1',
        contractVersion: '1',
        occurredAt: timestamp,
        eventId: 'legacy-event-2',
        payload: { ref: 'release/1', commit: 'def456', testsTotal: 3 },
      },
      { eventId: 'context-event-2' },
    );
    expect(result.eventId).toBe('context-event-2');
    expect(result.payload).toMatchObject({ branch: 'release/1', commit: 'def456', total: 3 });
  });

  it('maps test:begin payload variants and retry numbering', () => {
    const fromRetry = adapt({
      type: 'test:begin',
      runId: 'external-run-3',
      payload: {
        id: 'test-1',
        name: 'adds an item',
        fileName: 'tests/cart.spec.ts',
        suite: 'cart',
        retry: 2,
        timestamp,
      },
    });
    expect(fromRetry).toMatchObject({
      type: 'test.started',
      sequence: 1,
      payload: {
        testId: 'test-1',
        attempt: 3,
        status: 'running',
        title: 'adds an item',
        file: 'tests/cart.spec.ts',
        suite: 'cart',
      },
    });
    const explicitAttempt = legacyReporterAdapter(
      {
        type: 'test:begin',
        runId: 'external-run-3',
        eventId: 'legacy-begin-1',
        payload: { test_id: 'test-2', attempt: 0 },
      },
      { runId: 'canonical-run-1', sequence: 2 },
    );
    expect(explicitAttempt.eventId).toBe('legacy-begin-1');
    expect(explicitAttempt.payload).toMatchObject({
      testId: 'test-2',
      attempt: 1,
      title: 'test-2',
    });
  });

  it('maps test:end statuses, errors, durations, and artifacts', () => {
    const result = adapt({
      type: 'test:end',
      runId: 'external-run-4',
      payload: {
        testId: 'test-3',
        status: 'timedOut',
        duration: 125,
        error: { code: 'test_timeout', message: 'Exceeded 100ms' },
        artifactIds: ['trace-1', 42, 'video-1'],
        title: '',
        suite: 'checkout',
        specPath: 'tests/checkout.spec.ts',
      },
    });
    expect(result).toMatchObject({
      type: 'test.completed',
      payload: {
        testId: 'test-3',
        attempt: 1,
        status: 'timed_out',
        durationMs: 125,
        error: { code: 'test_timeout', message: 'Exceeded 100ms' },
        artifactIds: ['trace-1', 'video-1'],
        suite: 'checkout',
        file: 'tests/checkout.spec.ts',
      },
    });
    for (const status of [
      'passed',
      'success',
      'ok',
      'failed',
      'failure',
      'error',
      'unknown',
      'future',
    ]) {
      expect(
        adapt({ type: 'test:end', runId: 'external-run-4', payload: { testId: 'test-3', status } })
          .payload,
      ).toMatchObject({
        status: ['passed', 'success', 'ok'].includes(status)
          ? 'passed'
          : ['failed', 'failure', 'error'].includes(status)
            ? 'failed'
            : 'unknown',
      });
    }
    expect(
      adapt({ type: 'test:end', runId: 'external-run-4', payload: { testId: 'test-4', status: 7 } })
        .payload,
    ).toMatchObject({ status: 'unknown' });
  });

  it('maps every supported run:end outcome and nested summary variants', () => {
    const outcomes = [
      ['passed', 'complete', 'passed'],
      ['failed', 'complete', 'failed'],
      ['interrupted', 'cancelled', 'cancelled'],
      ['timedOut', 'timed_out', 'timed_out'],
      ['runner_lost', 'runner_lost', 'runner_lost'],
      ['infra_failed', 'infra_failed', 'infra_failed'],
      ['config_failed', 'config_failed', 'config_failed'],
      ['blocked', 'blocked', 'blocked'],
      ['partial', 'partial', 'partial'],
      ['future', 'complete', 'unknown'],
    ] as const;
    for (const [status, phase, outcome] of outcomes) {
      const result = adapt({
        type: 'run:end',
        runId: 'external-run-5',
        payload: { status },
      });
      expect(result.payload).toMatchObject({ phase, outcome });
    }
    const detailed = adapt({
      type: 'run:end',
      runId: 'external-run-5',
      payload: {
        result: { status: 'failed' },
        summary: { total: 3, passed: 1, failed: 1, flaky: 1, durationMs: 400 },
        errorMessage: 'One product test failed',
        artifactIds: ['report-1'],
      },
    });
    expect(detailed.payload).toMatchObject({
      outcome: 'failed',
      error: { code: 'legacy_error', message: 'One product test failed' },
      summary: { total: 3, passed: 1, failed: 1, flaky: 1, skipped: 0, unknown: 0 },
      artifactIds: ['report-1'],
    });
    const flatCounts = adapt({
      type: 'run:end',
      runId: 'external-run-5',
      payload: { total: 3, passed: 1, failed: 1, flaky: 1, duration: 50 },
    });
    expect(flatCounts.payload).toMatchObject({
      summary: { total: 3, passed: 1, failed: 1, flaky: 1, durationMs: 50 },
    });
    const defaultedCounts = adapt({
      type: 'run:end',
      runId: 'external-run-5',
      payload: { summary: { total: 1 } },
    });
    expect(defaultedCounts.payload).toMatchObject({
      summary: { total: 1, passed: 0, failed: 0, flaky: 0, durationMs: null },
    });
  });

  it('keeps unknown evidence unknown and supplies a timestamp when none exists', () => {
    const before = Date.now();
    const result = legacyReporterAdapter(
      { type: 'run:end', runId: 'external-run-6', error: null },
      { runId: 'canonical-run-6', sequence: 9 },
    );
    expect(result.payload).toMatchObject({ phase: 'complete', outcome: 'unknown' });
    expect(Date.parse(result.occurredAt)).toBeGreaterThanOrEqual(before);
    expect(result.type).toBe('run.completed');
    if (result.type === 'run.completed') {
      expect(result.payload.summary).toBeUndefined();
    }
  });

  it('rejects missing test IDs, unsupported versions, and invalid context', () => {
    expect(() => adapt({ type: 'test:begin', runId: 'external-run-7' })).toThrow(
      'Legacy test event requires testId',
    );
    expect(() => adapt({ type: 'test:end', runId: 'external-run-7', payload: {} })).toThrow(
      'Legacy test event requires testId',
    );
    expect(() =>
      adapt({
        type: 'run:start',
        runId: 'external-run-7',
        version: '2',
      } as unknown as LegacyReporterEventInput),
    ).toThrow();
    expect(() =>
      adapt({
        type: 'run:start',
        runId: 'external-run-7',
        contractVersion: '2',
      } as unknown as LegacyReporterEventInput),
    ).toThrow();
    expect(() => adapt({ type: 'unknown', runId: 'external-run-7' } as never)).toThrow();
    expect(() =>
      legacyReporterAdapter(
        { type: 'run:start', runId: 'external-run-7', timestamp: 'invalid' },
        context,
      ),
    ).toThrow();
    expect(LegacyReporterAdapterContextSchema.safeParse({ ...context, sequence: 0 }).success).toBe(
      false,
    );
    expect(
      LegacyReporterAdapterContextSchema.safeParse({ ...context, occurredAt: 'invalid' }).success,
    ).toBe(false);
  });

  // The adapter reads each canonical field from a list of legacy keys, in order. The mutation
  // survivors here were every alternative key and every precedence that no test exercised: a
  // mutant that dropped `timestamp` as a fallback, or swapped which summary key wins, still
  // passed. Each case below pins one fallback or one order, so removing it fails.
  describe('legacy key fallbacks and their precedence', () => {
    it('reads the event timestamp from payload when no explicit or envelope time is given', () => {
      const result = legacyReporterAdapter(
        { type: 'run:start', runId: 'r', timestamp: '2026-01-02T03:04:05.000Z' },
        { runId: 'c', sequence: 1 },
      );
      expect(result.occurredAt).toBe('2026-01-02T03:04:05.000Z');
    });

    it('prefers occurredAt over timestamp, and the context time over both', () => {
      const payloadTimes = {
        type: 'run:start',
        runId: 'r',
        occurredAt: '2026-02-02T00:00:00.000Z',
        timestamp: '2026-01-01T00:00:00.000Z',
      } as const;
      expect(legacyReporterAdapter(payloadTimes, { runId: 'c', sequence: 1 }).occurredAt).toBe(
        '2026-02-02T00:00:00.000Z',
      );
      expect(
        legacyReporterAdapter(payloadTimes, {
          runId: 'c',
          sequence: 1,
          occurredAt: '2026-03-03T00:00:00.000Z',
        }).occurredAt,
      ).toBe('2026-03-03T00:00:00.000Z');
    });

    it('counts a retry as one attempt higher, but an explicit attempt wins over it', () => {
      const retried = adapt({
        type: 'test:begin',
        runId: 'r',
        payload: { testId: 't', retry: 2 },
      });
      expect(retried.type).toBe('test.started');
      if (retried.type === 'test.started') expect(retried.payload.attempt).toBe(3);
      const explicit = adapt({
        type: 'test:begin',
        runId: 'r',
        payload: { testId: 't', attempt: 5, retry: 2 },
      });
      if (explicit.type === 'test.started') expect(explicit.payload.attempt).toBe(5);
    });

    it('reads a test title from name, a file from any of its four keys, and a suite', () => {
      const result = adapt({
        type: 'test:end',
        runId: 'r',
        payload: { testId: 't', name: 'renders', specPath: 'e2e/a.spec.ts', suite: 'smoke' },
      });
      expect(result.type).toBe('test.completed');
      if (result.type === 'test.completed') {
        expect(result.payload.title).toBe('renders');
        expect(result.payload.file).toBe('e2e/a.spec.ts');
        expect(result.payload.suite).toBe('smoke');
      }
    });

    it('builds an error from errorMessage, and takes the code only from the nested error', () => {
      const flat = adapt({
        type: 'test:end',
        runId: 'r',
        payload: { testId: 't', status: 'failed', errorMessage: 'boom' },
      });
      if (flat.type === 'test.completed') {
        expect(flat.payload.error).toEqual({ code: 'legacy_error', message: 'boom' });
      }
      const nested = adapt({
        type: 'test:end',
        runId: 'r',
        payload: { testId: 't', status: 'failed', error: { message: 'deep', code: 'E_DEEP' } },
      });
      if (nested.type === 'test.completed') {
        expect(nested.payload.error).toEqual({ code: 'E_DEEP', message: 'deep' });
      }
    });

    it('reads every summary count and duration from the nested summary, and from the flat payload', () => {
      const nested = adapt({
        type: 'run:end',
        runId: 'r',
        payload: {
          outcome: 'passed',
          summary: {
            total: 9,
            passed: 5,
            failed: 1,
            flaky: 1,
            skipped: 1,
            unknown: 1,
            durationMs: 42,
          },
        },
      });
      if (nested.type === 'run.completed') {
        expect(nested.payload.summary).toMatchObject({
          total: 9,
          passed: 5,
          failed: 1,
          flaky: 1,
          skipped: 1,
          unknown: 1,
          durationMs: 42,
        });
      }
      const flat = adapt({
        type: 'run:end',
        runId: 'r',
        payload: { outcome: 'passed', total: 3, passed: 3, duration: 7 },
      });
      if (flat.type === 'run.completed') {
        expect(flat.payload.summary).toMatchObject({ total: 3, passed: 3, durationMs: 7 });
      }
    });

    it('reads the run outcome from a nested result when the top level has none', () => {
      const result = adapt({
        type: 'run:end',
        runId: 'r',
        payload: { result: { status: 'failure' } },
      });
      expect(result.payload).toMatchObject({ outcome: 'failed', phase: 'complete' });
    });

    it('reads run:start branch and commit from their alternative keys', () => {
      const result = adapt({
        type: 'run:start',
        runId: 'r',
        payload: { ref: 'release/1.0', commitSha: 'deadbee', testsTotal: 12 },
      });
      expect(result.payload).toMatchObject({ branch: 'release/1.0', commit: 'deadbee', total: 12 });
    });

    it('puts the test id and attempt into the deterministic event id, so they disambiguate replays', () => {
      const first = adapt({
        type: 'test:begin',
        runId: 'r',
        payload: { testId: 't1', attempt: 1 },
      });
      const sameTestRetry = adapt({
        type: 'test:begin',
        runId: 'r',
        payload: { testId: 't1', attempt: 2 },
      });
      const otherTest = adapt({
        type: 'test:begin',
        runId: 'r',
        payload: { testId: 't2', attempt: 1 },
      });
      expect(first.eventId).not.toBe(sameTestRetry.eventId);
      expect(first.eventId).not.toBe(otherTest.eventId);
      expect(first.eventId).toContain('t1');
    });

    it('leaves the test id and attempt slots empty for a run event', () => {
      // The two empty slots in the deterministic id are what a run event writes when it
      // has no test id and no attempt. A mutation that filled them survived because no
      // test read the whole id; this pins the shape.
      const result = adapt({ type: 'run:start', runId: 'external run/1' });
      expect(result.eventId).toBe('legacy:run%3Astart:external%20run%2F1::');
    });

    it('prefers the context event id over the event envelope for a test:end', () => {
      const result = adapt(
        {
          type: 'test:end',
          runId: 'r',
          eventId: 'from-envelope',
          payload: { testId: 't', status: 'passed' },
        },
        { eventId: 'from-context' },
      );
      expect(result.eventId).toBe('from-context');
    });

    it('skips a non-finite number and takes the next key', () => {
      // `Number.isFinite` does not coerce, so the only input that tells the two readings
      // apart is a value that is a number and is not finite: a mutated `&&` to `||`
      // accepts `NaN`, the envelope then refuses it, and the duration that should have
      // been 25 is missing. A string would not distinguish them.
      const result = adapt({
        type: 'test:end',
        runId: 'r',
        payload: { testId: 't', durationMs: Number.NaN, duration: 25 },
      });
      expect(result.type).toBe('test.completed');
      if (result.type === 'test.completed') expect(result.payload.durationMs).toBe(25);
    });

    it('falls back to the payload timestamp when the envelope has none', () => {
      const result = legacyReporterAdapter(
        {
          type: 'run:start',
          runId: 'r',
          payload: { timestamp: '2026-04-04T00:00:00.000Z' },
        },
        { runId: 'c', sequence: 1 },
      );
      expect(result.occurredAt).toBe('2026-04-04T00:00:00.000Z');
    });

    it('reads an error message from the flat message key and ignores an empty one', () => {
      const result = adapt({
        type: 'test:end',
        runId: 'r',
        errorMessage: '',
        payload: { testId: 't', status: 'failed', message: 'flat failure' },
      });
      if (result.type === 'test.completed') {
        expect(result.payload.error).toEqual({ code: 'legacy_error', message: 'flat failure' });
      }
    });

    it('reads a title from name when the title key is an empty string', () => {
      const result = adapt({
        type: 'test:begin',
        runId: 'r',
        payload: { testId: 't', title: '', name: 'from name' },
      });
      if (result.type === 'test.started') expect(result.payload.title).toBe('from name');
    });

    it('reads a file from its plain keys and a suite from the payload', () => {
      const result = adapt({
        type: 'test:end',
        runId: 'r',
        payload: { testId: 't', file: 'a.spec.ts', suite: 'smoke' },
      });
      if (result.type === 'test.completed') {
        expect(result.payload.file).toBe('a.spec.ts');
        expect(result.payload.suite).toBe('smoke');
      }
    });

    it('takes the nested summary over a flat total and defaults every count', () => {
      const result = adapt({
        type: 'run:end',
        runId: 'r',
        payload: {
          outcome: 'passed',
          total: 99,
          skipped: 1,
          unknown: 2,
          summary: { total: 4, durationMs: 12 },
        },
      });
      if (result.type === 'run.completed') {
        expect(result.payload.summary).toMatchObject({
          total: 4,
          passed: 0,
          failed: 0,
          flaky: 0,
          skipped: 1,
          unknown: 2,
          durationMs: 12,
        });
      }
    });

    it('returns no artifact ids when the payload value is not an array', () => {
      const result = adapt({
        type: 'test:end',
        runId: 'r',
        payload: { testId: 't', artifactIds: 'trace-1' },
      });
      if (result.type === 'test.completed') expect(result.payload.artifactIds).toEqual([]);
    });

    it('reads each alternative title, file and status key on its own', () => {
      // Each key the adapter accepts in order is a mutation target, and a test that sends
      // two of them passes whichever one the mutant kept. These send exactly one.
      const cases: Array<[string, Record<string, unknown>, 'title' | 'file', string]> = [
        ['title', { title: 'by title' }, 'title', 'by title'],
        ['name', { name: 'by name' }, 'title', 'by name'],
        ['file', { file: 'by-file.ts' }, 'file', 'by-file.ts'],
        ['fileName', { fileName: 'by-filename.ts' }, 'file', 'by-filename.ts'],
        ['specPath', { specPath: 'by-spec.ts' }, 'file', 'by-spec.ts'],
        ['path', { path: 'by-path.ts' }, 'file', 'by-path.ts'],
      ];
      for (const [name, extra, field, expected] of cases) {
        const result = adapt({
          type: 'test:end',
          runId: 'r',
          payload: { testId: 't', ...extra },
        });
        expect(result.type, name).toBe('test.completed');
        if (result.type === 'test.completed') expect(result.payload[field], name).toBe(expected);
      }
      const viaResult = adapt({
        type: 'test:end',
        runId: 'r',
        payload: { testId: 't', result: 'passed' },
      });
      if (viaResult.type === 'test.completed') expect(viaResult.payload.status).toBe('passed');
      const viaOutcome = adapt({
        type: 'run:end',
        runId: 'r',
        payload: { outcome: 'passed' },
      });
      expect(viaOutcome.payload).toMatchObject({ outcome: 'passed' });
      const viaNestedOutcome = adapt({
        type: 'run:end',
        runId: 'r',
        payload: { result: { outcome: 'failed' } },
      });
      expect(viaNestedOutcome.payload).toMatchObject({ outcome: 'failed' });
    });

    it('prefers the durationMs key over duration, and payload occurredAt over timestamp', () => {
      const duration = adapt({
        type: 'test:end',
        runId: 'r',
        payload: { testId: 't', durationMs: 50, duration: 25 },
      });
      if (duration.type === 'test.completed') expect(duration.payload.durationMs).toBe(50);
      const time = legacyReporterAdapter(
        {
          type: 'run:start',
          runId: 'r',
          payload: {
            occurredAt: '2026-05-05T00:00:00.000Z',
            timestamp: '2026-06-06T00:00:00.000Z',
          },
        },
        { runId: 'c', sequence: 1 },
      );
      expect(time.occurredAt).toBe('2026-05-05T00:00:00.000Z');
    });
  });
});
