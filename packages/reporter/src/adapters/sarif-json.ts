import type { CanonicalRunResult } from '@lupin/shared-contracts';
import { canonicalRunResult, type CanonicalAttemptInput } from '../canonical-run-result.js';
import type { ProducerAdapter, ProducerContext } from '../adapter.js';
import { type Json, list, record, text } from './json-fields.js';
import type { CanonicalStatus } from '../producer-status.js';
import { safeRelativePath } from '../safe-path.js';

/**
 * SARIF 2.1.0 on the **test door**: one attempt per result, named `ruleId @ uri`.
 *
 * The health door (`adapters/sarif.ts`) maps the same document to findings, which is a
 * different question: a finding's severity and age feed a dimension, while a run needs an
 * attempt and a verdict. Both read the format so a scanner is one document, and neither
 * invents a test whose identity the scanner did not state.
 *
 * An `error` result fails the run. A `warning` or `note` is recorded as `unknown` — present,
 * visible, and not a pass — because the plan's suppression policy decides what to do with a
 * warning and the adapter must not silently convert it to one. A scan with no results is
 * `passed`: silence from a scanner that ran is evidence.
 *
 * A runner that says `executionSuccessful: false` **with no results** is refused rather than
 * reported clean: a scan that never completed is `infra_failed`, not an empty pass. A result
 * outranks the flag — Nuclei writes `false` on a successful scan that produced findings — and
 * refusing such a document would discard the evidence the tool just wrote.
 */
export const SARIF_JSON_ADAPTER_VERSION = '1';

function statusForLevel(level: string | null): CanonicalStatus {
  if (level === 'error') return 'failed';
  return 'unknown';
}

/** A stable, lowercase tool name for the id; `Semgrep` and `semgrep` are one tool. */
function toolName(run: Json): string {
  const tool = record(run['tool']);
  const driver = record(tool?.['driver']);
  const name = text(driver?.['name']) ?? 'sarif';
  return (
    name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, '.')
      .replaceAll(/^\.|\.$/gu, '') || 'sarif'
  );
}

interface CollectedResults {
  attempts: CanonicalAttemptInput[];
  findings: Array<Record<string, string>>;
  sawResults: boolean;
  executionFailed: boolean;
}

/** The result's identity, from the fields SARIF allows it to be stated in. */
function resultFields(result: Record<string, unknown>): {
  ruleId: string;
  body: string;
  uri: string;
  level: string | null;
} {
  const rule = record(result['rule']);
  const ruleId = text(result['ruleId']) ?? text(rule?.['id']) ?? 'unknown-rule';
  const message = record(result['message']);
  const body = text(message?.['text']) ?? '';
  const location = record(list(result['locations'])[0]);
  const physical = record(location?.['physicalLocation']);
  const artifact = record(physical?.['artifactLocation']);
  const raw = text(artifact?.['uri']) ?? '';
  return {
    ruleId,
    body,
    uri: raw === '' ? '' : safeRelativePath(raw),
    level: text(result['level']),
  };
}

/** One result as an attempt, and the row the provenance keeps for it. */
function attemptFor(
  result: Record<string, unknown>,
  tool: string,
  context: ProducerContext,
  order: Map<string, number>,
): { attempt: CanonicalAttemptInput; finding: Record<string, string> } {
  const { ruleId, body, uri, level } = resultFields(result);
  const base = `${tool}.${ruleId}${uri === '' ? '' : `@${uri}`}`;
  const index = (order.get(base) ?? 0) + 1;
  order.set(base, index);
  const status = statusForLevel(level);
  return {
    attempt: {
      index,
      testId: base,
      specPath: uri === '' ? 'sarif/scan' : uri,
      title: `${ruleId}${body === '' ? '' : `: ${body}`}`.slice(0, 500),
      status,
      rawStatus: level ?? 'none',
      startedAt: context.startedAt,
      flakiness: 'unknown',
      ...(status === 'failed' ? { error: { message: body === '' ? ruleId : body } } : {}),
    },
    finding: { tool, ruleId, level: level ?? 'none', uri },
  };
}

/** Every invocation and result of one run, folded into the collection. */
function collectRun(
  runValue: unknown,
  context: ProducerContext,
  order: Map<string, number>,
  collected: CollectedResults,
): void {
  const run = record(runValue);
  if (run === null) return;
  for (const invocationValue of list(run['invocations'])) {
    if (record(invocationValue)?.['executionSuccessful'] === false)
      collected.executionFailed = true;
  }
  const tool = toolName(run);
  for (const resultValue of list(run['results'])) {
    const result = record(resultValue);
    if (result === null) continue;
    collected.sawResults = true;
    const { attempt, finding } = attemptFor(result, tool, context, order);
    collected.attempts.push(attempt);
    collected.findings.push(finding);
  }
}

export function parseSarifJson(input: Uint8Array, context: ProducerContext): CanonicalRunResult {
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder().decode(input));
  } catch {
    throw new Error('SARIF report is not JSON');
  }
  const root = record(document);
  const runs = list(root?.['runs']);
  if (root === null || runs.length === 0) {
    throw new Error('document is not a SARIF report: no runs');
  }
  const version = text(root['version']);
  if (version !== null && !version.startsWith('2.1')) {
    throw new Error(`unsupported SARIF version ${version}`);
  }

  const collected: CollectedResults = {
    attempts: [],
    findings: [],
    sawResults: false,
    executionFailed: false,
  };
  const order = new Map<string, number>();
  for (const runValue of runs) collectRun(runValue, context, order, collected);

  if (!collected.sawResults) {
    if (collected.executionFailed) {
      throw new Error('SARIF run reports the scanner did not execute successfully');
    }
    return canonicalRunResult(
      {
        outcomes: ['passed'],
        attempts: [
          {
            index: 1,
            testId: 'sarif.scan',
            specPath: 'sarif/scan',
            title: 'SARIF scan completed and raised no findings',
            status: 'passed',
            rawStatus: 'none',
            startedAt: context.startedAt,
            flakiness: 'unknown',
          },
        ],
        producer: 'sarif',
        verifier: 'packages/reporter sarif-json',
        provenance: { findings: [] },
      },
      context,
    );
  }

  return canonicalRunResult(
    {
      outcomes: collected.attempts.map((attempt) => attempt.status),
      attempts: collected.attempts,
      producer: 'sarif',
      verifier: 'packages/reporter sarif-json',
      // Every result, verbatim enough to re-derive the verdict.
      provenance: { findings: collected.findings },
    },
    context,
  );
}

export const sarifJsonAdapter: ProducerAdapter = {
  mediaType: 'application/sarif+json',
  parse: parseSarifJson,
};
