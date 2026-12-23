import type { CanonicalRunResult } from '@lupin/shared-contracts';
import { canonicalRunResult, type CanonicalAttemptInput } from '../canonical-run-result.js';
import type { ProducerAdapter, ProducerContext } from '../adapter.js';
import { list, record, text } from './json-fields.js';
import type { CanonicalStatus } from '../producer-status.js';
import { safeRelativePath } from '../safe-path.js';

/**
 * Pa11y JSON on the test door: one attempt per issue, one clean marker per page.
 *
 * Pa11y's `type` is the whole severity vocabulary it has: `error` fails the run, and a
 * `warning` or `notice` is recorded as `unknown` so a policy can see it without the adapter
 * deciding it is a pass. A page with no issues gets one `passed` attempt named after itself.
 * A document with no page is refused — a run that scanned nothing is not a clean page.
 */
export const PA11Y_JSON_ADAPTER_VERSION = '1';

function statusForType(type: string | null): CanonicalStatus {
  return type === 'error' ? 'failed' : 'unknown';
}

function pagePath(url: string): string {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname.replace(/^\/+/u, '');
    return pathname === '' ? 'index.html' : safeRelativePath(pathname);
  } catch {
    return safeRelativePath(url) || 'pa11y/scan';
  }
}

/** The one attempt an empty report contributes; Pa11y writes [] for a clean wrapper. */
function emptyScan(context: ProducerContext): CanonicalRunResult {
  return canonicalRunResult(
    {
      outcomes: ['passed'],
      attempts: [
        {
          index: 1,
          testId: 'pa11y.scan',
          specPath: 'pa11y/scan',
          title: 'Pa11y scan completed and raised no issues',
          status: 'passed',
          rawStatus: 'clean',
          startedAt: context.startedAt,
          flakiness: 'unknown',
        },
      ],
      producer: 'pa11y',
      verifier: 'packages/reporter pa11y-json',
      provenance: { pages: [] },
    },
    context,
  );
}

/** The one attempt a page with no issues contributes. */
function cleanAttempt(path: string, context: ProducerContext): CanonicalAttemptInput {
  return {
    index: 1,
    testId: `pa11y.clean@${path}`,
    specPath: path,
    title: `${path}: no accessibility issues`,
    status: 'passed',
    rawStatus: 'clean',
    startedAt: context.startedAt,
    flakiness: 'unknown',
  };
}

/** Every issue of one page as an attempt; the page's path is the spec. */
function issueAttempts(
  issues: readonly unknown[],
  path: string,
  context: ProducerContext,
  order: Map<string, number>,
): CanonicalAttemptInput[] {
  const attempts: CanonicalAttemptInput[] = [];
  for (const issueValue of issues) {
    const issue = record(issueValue);
    if (issue === null) continue;
    const code = text(issue['code']) ?? 'unknown-rule';
    const type = text(issue['type']);
    const message = text(issue['message']) ?? code;
    const selector = text(issue['selector']) ?? '';
    const base = `pa11y.${code}@${path}`;
    const index = (order.get(base) ?? 0) + 1;
    order.set(base, index);
    const status = statusForType(type);
    attempts.push({
      index,
      testId: base,
      specPath: path,
      title: `${code}: ${message}`.slice(0, 500),
      status,
      rawStatus: type ?? 'none',
      startedAt: context.startedAt,
      flakiness: 'unknown',
      ...(status === 'failed'
        ? { error: { message: selector === '' ? message : `${message}\n${selector}` } }
        : {}),
    });
  }
  return attempts;
}

export function parsePa11yJson(input: Uint8Array, context: ProducerContext): CanonicalRunResult {
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder().decode(input));
  } catch {
    throw new Error('Pa11y report is not JSON');
  }
  if (!Array.isArray(document)) {
    throw new Error('document is not a Pa11y report: expected an array of pages');
  }
  if (document.length === 0) return emptyScan(context);

  const attempts: CanonicalAttemptInput[] = [];
  const order = new Map<string, number>();
  const pages: string[] = [];
  for (const pageValue of document) {
    const page = record(pageValue);
    if (page === null) continue;
    const path = pagePath(text(page['pageUrl']) ?? '');
    pages.push(path);
    const issues = list(page['issues']);
    attempts.push(
      ...(issues.length === 0
        ? [cleanAttempt(path, context)]
        : issueAttempts(issues, path, context, order)),
    );
  }

  if (attempts.length === 0) {
    throw new Error('Pa11y report contains no page this adapter could read');
  }

  return canonicalRunResult(
    {
      outcomes: attempts.map((attempt) => attempt.status),
      attempts,
      producer: 'pa11y',
      verifier: 'packages/reporter pa11y-json',
      provenance: { pages },
    },
    context,
  );
}

export const pa11yJsonAdapter: ProducerAdapter = {
  mediaType: 'application/json',
  parse: parsePa11yJson,
};
