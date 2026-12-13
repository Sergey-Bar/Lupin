import type { CanonicalRunResult } from '@lupin/shared-contracts';
import { canonicalRunResult } from '../canonical-run-result.js';
import type { ProducerAdapter, ProducerContext } from '../adapter.js';
import { finite, record, type Json } from './json-fields.js';

/**
 * Artillery's aggregate JSON on the test door: one attempt for the run.
 *
 * Artillery's `--output` report is a summary of counters and latency, not a list of named
 * scenarios, so inventing one attempt per flow would be inventing names the report does not
 * contain. The run gets one attempt named `artillery.run`; its status is failed when any
 * `errors.*`, `vusers.failed` or 5xx response counter is non-zero, and its duration is the
 * p95 response time the report itself measured. The counters stay in `provenance`, so a
 * verdict can be re-derived without the original file.
 */
export const ARTILLERY_JSON_ADAPTER_VERSION = '1';

/** The counter that makes the run a failure, or null. */
function failureCounter(counters: Json): string | null {
  for (const [name, value] of Object.entries(counters)) {
    const count = finite(value);
    if (count === null || count <= 0) continue;
    if (
      name.startsWith('errors.') ||
      name === 'vusers.failed' ||
      /^http\.codes\.5\d\d$/u.test(name)
    ) {
      return name;
    }
  }
  return null;
}

/** The first non-zero entry of a plain `{ name: count }` object. */
function firstCounted(entries: Json, label: (name: string) => string | null): string | null {
  for (const [name, value] of Object.entries(entries)) {
    const count = finite(value);
    if (count !== null && count > 0) {
      const rendered = label(name);
      if (rendered !== null) return rendered;
    }
  }
  return null;
}

export function parseArtilleryJson(
  input: Uint8Array,
  context: ProducerContext,
): CanonicalRunResult {
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder().decode(input));
  } catch {
    throw new Error('Artillery report is not JSON');
  }
  const root = record(document);
  const aggregate = record(root?.['aggregate']);
  if (root === null || aggregate === null) {
    throw new Error('document is not an Artillery report: no aggregate');
  }
  const counters = record(aggregate['counters']) ?? {};
  const summaries = record(aggregate['summaries']) ?? {};
  const responseTime = record(summaries['http.response_time']);
  // Artillery 1.x writes `latency`/`errors`/`codes` at the aggregate; 2.x writes `counters`
  // and `summaries`. Both are the same report at different ages, and a run may arrive from
  // either, so the adapter reads the one that is present rather than declaring a version.
  const latency = record(aggregate['latency']);
  const errors = record(aggregate['errors']) ?? {};
  const codes = record(aggregate['codes']) ?? {};
  const known =
    responseTime !== null ||
    latency !== null ||
    aggregate['requestsCompleted'] !== undefined ||
    Object.keys(counters).length > 0;
  if (!known) {
    throw new Error('document is not an Artillery report: no counters or latency');
  }
  const p95 = finite(responseTime?.['p95']) ?? finite(latency?.['p95']);
  const median = finite(responseTime?.['median']) ?? finite(latency?.['median']);
  const durationMs = p95 ?? median ?? undefined;
  const failed =
    failureCounter(counters) ??
    firstCounted(errors, (name) => `errors.${name}`) ??
    firstCounted(codes, (name) => (/^5\d\d$/u.test(name) ? `http.codes.${name}` : null));
  const requests = finite(counters['http.requests']) ?? finite(aggregate['requestsCompleted']) ?? 0;
  const failedRequests =
    Object.entries(counters)
      .filter(
        ([name, value]) =>
          finite(value) !== null &&
          (name.startsWith('errors.') || /^http\.codes\.5\d\d$/u.test(name)),
      )
      .reduce((sum, [, value]) => sum + (finite(value) ?? 0), 0) +
    Object.values(errors).reduce<number>((sum, value) => sum + (finite(value) ?? 0), 0) +
    Object.entries(codes)
      .filter(([name]) => /^5\d\d$/u.test(name))
      .reduce<number>((sum, [, value]) => sum + (finite(value) ?? 0), 0);
  const failedCount =
    failed === null
      ? 0
      : (finite(counters[failed]) ??
        finite(errors[failed.replace(/^errors\./u, '')]) ??
        finite(codes[failed.replace(/^http\.codes\./u, '')]) ??
        0);

  return canonicalRunResult(
    {
      outcomes: [failed === null ? 'passed' : 'failed'],
      attempts: [
        {
          index: 1,
          testId: 'artillery.run',
          specPath: 'artillery/run',
          title: `Artillery run: ${String(requests)} requests, ${String(failedRequests)} failed`,
          status: failed === null ? 'passed' : 'failed',
          rawStatus: failed ?? 'no failure counter',
          ...(durationMs === undefined ? {} : { durationMs }),
          startedAt: context.startedAt,
          flakiness: 'unknown',
          ...(failed === null
            ? {}
            : { error: { message: `Artillery reported ${failed} = ${String(failedCount)}` } }),
        },
      ],
      producer: 'artillery',
      verifier: 'packages/reporter artillery-json',
      provenance: { counters },
    },
    context,
  );
}

export const artilleryJsonAdapter: ProducerAdapter = {
  mediaType: 'application/json',
  parse: parseArtilleryJson,
};
