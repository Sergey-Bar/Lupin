import type { CanonicalRunResult } from '@lupin/shared-contracts';
import { canonicalRunResult, type CanonicalAttemptInput } from '../canonical-run-result.js';
import type { ProducerAdapter, ProducerContext } from '../adapter.js';
import { list, record, text } from './json-fields.js';
import type { CanonicalStatus } from '../producer-status.js';

/**
 * BackstopJS's JSON report on the test door: one attempt per captured comparison.
 *
 * BackstopJS writes `status` as `pass` or `fail`; a comparison that threw is not either and
 * is recorded as `unknown`, never as a pass. The mismatch percentage BackstopJS measured is
 * carried in the failure, so a red comparison says how red. A report with no test is
 * refused — a suite that compared nothing did not verify anything.
 */
export const BACKSTOP_JSON_ADAPTER_VERSION = '1';

function statusOf(value: string | null): CanonicalStatus {
  if (value === 'pass') return 'passed';
  if (value === 'fail') return 'failed';
  return 'unknown';
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, '-')
      .replaceAll(/^-|-$/gu, '') || 'comparison'
  );
}

/** One comparison entry as an attempt, or null when it carries no pair. */
function attemptFor(
  testValue: unknown,
  context: ProducerContext,
  order: Map<string, number>,
): CanonicalAttemptInput | null {
  const entry = record(testValue);
  if (entry === null) return null;
  const pair = record(entry['pair']);
  if (pair === null) return null;
  const fileName = text(pair['fileName']) ?? 'comparison';
  const label = text(pair['label']) ?? fileName;
  const viewport = text(pair['viewportLabel']) ?? '';
  const diff = record(pair['diff']);
  const mismatch = text(diff?.['misMatchPercentage']) ?? '';
  const status = statusOf(text(entry['status']));
  const index = (order.get(fileName) ?? 0) + 1;
  order.set(fileName, index);
  return {
    index,
    testId: `backstop.${fileName}`,
    specPath: `backstop/${slug(fileName)}`,
    title: `${label}${viewport === '' ? '' : ` (${viewport})`}: ${status}`,
    status,
    rawStatus: text(entry['status']) ?? 'none',
    startedAt: context.startedAt,
    flakiness: 'unknown',
    ...(status === 'failed'
      ? {
          error: {
            message:
              mismatch === ''
                ? `${label} did not match its reference`
                : `${label} differs from its reference by ${mismatch}%`,
          },
        }
      : {}),
  };
}

export function parseBackstopJson(input: Uint8Array, context: ProducerContext): CanonicalRunResult {
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder().decode(input));
  } catch {
    throw new Error('BackstopJS report is not JSON');
  }
  const root = record(document);
  const tests = list(root?.['tests']);
  if (root === null || tests.length === 0) {
    throw new Error('document is not a BackstopJS report: it carries no comparison');
  }

  const order = new Map<string, number>();
  const attempts: CanonicalAttemptInput[] = [];
  for (const testValue of tests) {
    const attempt = attemptFor(testValue, context, order);
    if (attempt !== null) attempts.push(attempt);
  }
  if (attempts.length === 0) {
    throw new Error('BackstopJS report contains no readable comparison');
  }

  return canonicalRunResult(
    {
      outcomes: attempts.map((attempt) => attempt.status),
      attempts,
      producer: 'backstop',
      verifier: 'packages/reporter backstop-json',
      provenance: { comparisons: attempts.length },
    },
    context,
  );
}

export const backstopJsonAdapter: ProducerAdapter = {
  mediaType: 'application/json',
  parse: parseBackstopJson,
};
