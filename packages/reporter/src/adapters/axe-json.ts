import type { CanonicalRunResult } from '@lupin/shared-contracts';
import { canonicalRunResult, type CanonicalAttemptInput } from '../canonical-run-result.js';
import type { ProducerAdapter, ProducerContext } from '../adapter.js';
import { type Json, list, record, text } from './json-fields.js';
import type { CanonicalStatus } from '../producer-status.js';
import { safeRelativePath } from '../safe-path.js';

/**
 * axe-core JSON on the **test door**: one attempt per violation, one clean marker per page.
 *
 * The health adapter (`adapters/axe.ts`) groups violations by rule and feeds the accessibility
 * dimension. This one answers the runner's question: did the page pass the scan it was given?
 * A serious or critical violation fails the run; a minor or moderate one is recorded as
 * `unknown` and never silently becomes a pass. A page with no violations gets one `passed`
 * attempt named after itself, so a clean page is evidence and not an empty list.
 *
 * A document with no page is refused: an axe run that scanned nothing is not a clean page.
 */
export const AXE_JSON_ADAPTER_VERSION = '1';

function statusForImpact(impact: string | null): CanonicalStatus {
  if (impact === 'critical' || impact === 'serious') return 'failed';
  return 'unknown';
}

/** The page a result belongs to, as a relative path. A URL is a location, not a file path. */
function pagePath(url: string): string {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname.replace(/^\/+/u, '');
    return pathname === '' ? 'index.html' : safeRelativePath(pathname);
  } catch {
    return safeRelativePath(url) || 'axe/scan';
  }
}

/** The one attempt a page with no violations contributes. */
function cleanAttempt(path: string, context: ProducerContext): CanonicalAttemptInput {
  return {
    index: 1,
    testId: `axe.clean@${path}`,
    specPath: path,
    title: `${path}: no accessibility violations`,
    status: 'passed',
    rawStatus: 'clean',
    startedAt: context.startedAt,
    flakiness: 'unknown',
  };
}

/** Every violation of one page as an attempt; the page's path is the spec. */
function violationAttempts(
  violations: readonly unknown[],
  path: string,
  context: ProducerContext,
  order: Map<string, number>,
): CanonicalAttemptInput[] {
  const attempts: CanonicalAttemptInput[] = [];
  for (const violationValue of violations) {
    const violation = record(violationValue);
    if (violation === null) continue;
    const id = text(violation['id']) ?? 'unknown-rule';
    const impact = text(violation['impact']);
    const help = text(violation['help']) ?? id;
    const nodes = list(violation['nodes']).length;
    const base = `axe.${id}@${path}`;
    const index = (order.get(base) ?? 0) + 1;
    order.set(base, index);
    const status = statusForImpact(impact);
    const detail = `${help}${nodes === 1 ? '' : ` (${String(nodes)} nodes)`}`;
    attempts.push({
      index,
      testId: base,
      specPath: path,
      title: `${id}: ${detail}`.slice(0, 500),
      status,
      rawStatus: impact ?? 'none',
      startedAt: context.startedAt,
      flakiness: 'unknown',
      ...(status === 'failed' ? { error: { message: detail } } : {}),
    });
  }
  return attempts;
}

export function parseAxeJson(input: Uint8Array, context: ProducerContext): CanonicalRunResult {
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder().decode(input));
  } catch {
    throw new Error('axe report is not JSON');
  }
  if (!Array.isArray(document) || document.length === 0) {
    throw new Error('document is not an axe report: it carries no scanned page');
  }

  const attempts: CanonicalAttemptInput[] = [];
  const order = new Map<string, number>();
  const pages: Array<Json & { path: string }> = [];
  for (const pageValue of document) {
    const page = record(pageValue);
    if (page === null) continue;
    const path = pagePath(text(page['url']) ?? '');
    pages.push({ ...page, path });
    const violations = list(page['violations']);
    attempts.push(
      ...(violations.length === 0
        ? [cleanAttempt(path, context)]
        : violationAttempts(violations, path, context, order)),
    );
  }

  if (attempts.length === 0) {
    throw new Error('axe report contains no page this adapter could read');
  }

  return canonicalRunResult(
    {
      outcomes: attempts.map((attempt) => attempt.status),
      attempts,
      producer: 'axe',
      verifier: 'packages/reporter axe-json',
      provenance: { pages: pages.map((page) => page.path) },
    },
    context,
  );
}

export const axeJsonAdapter: ProducerAdapter = {
  mediaType: 'application/json',
  parse: parseAxeJson,
};
