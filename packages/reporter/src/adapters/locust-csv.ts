import type { CanonicalRunResult } from '@lupin/shared-contracts';
import { canonicalRunResult, type CanonicalAttemptInput } from '../canonical-run-result.js';
import type { ProducerAdapter, ProducerContext } from '../adapter.js';

/**
 * Locust's `*_stats.csv` on the test door: one attempt per request name.
 *
 * Locust writes one row per `(method, name)` plus an `Aggregated` row. The aggregate is the
 * report's own total and is not a request, so it is skipped; each named row becomes an
 * attempt, failed when its `Failure Count` is non-zero. The duration is the mean Locust
 * measured, not one this adapter derives. A file with only the aggregate row is refused —
 * a load run that made no request did not test anything.
 */
export const LOCUST_CSV_ADAPTER_VERSION = '1';

function consumeQuoted(
  line: string,
  index: number,
  field: string,
): { field: string; index: number; quoted: boolean } {
  const character = line[index];
  if (character === '"' && line[index + 1] === '"') {
    return { field: field + '"', index: index + 1, quoted: true };
  }
  if (character === '"') return { field, index, quoted: false };
  return { field: field + character, index, quoted: true };
}

/** One CSV line, honouring quoted fields and doubled quotes. */
function parseLine(line: string): string[] {
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      const consumed = consumeQuoted(line, index, field);
      field = consumed.field;
      index = consumed.index;
      quoted = consumed.quoted;
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      fields.push(field);
      field = '';
    } else {
      field += character;
    }
  }
  fields.push(field);
  return fields;
}

function slug(name: string): string {
  return (
    name
      .replace(/^\/+/u, '')
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, '-')
      .replaceAll(/^-|-$/gu, '') || 'request'
  );
}

interface Columns {
  name: number;
  requests: number;
  failures: number;
  average: number;
}

/** The four columns this adapter reads, or the reason the header is not a stats header. */
function columnsOf(header: string[]): Columns {
  const index = (name: string): number => header.indexOf(name);
  const columns: Columns = {
    name: index('Name'),
    requests: index('Request Count'),
    failures: index('Failure Count'),
    average: index('Average Response Time'),
  };
  if (Object.values(columns).includes(-1)) {
    throw new Error('document is not a Locust stats CSV: its header is not the stats columns');
  }
  return columns;
}

/** One request row as an attempt, or null for the aggregate and blank rows. */
function rowAttempt(
  fields: string[],
  columns: Columns,
  context: ProducerContext,
): CanonicalAttemptInput | null {
  const name = fields[columns.name]?.trim() ?? '';
  if (name === '' || name === 'Aggregated') return null;
  const requests = Number(fields[columns.requests]);
  const failures = Number(fields[columns.failures]);
  const average = Number(fields[columns.average]);
  const failedCount = Number.isFinite(failures) ? failures : 0;
  const requestCount = Number.isFinite(requests) ? requests : 0;
  const status = failedCount > 0 ? 'failed' : 'passed';
  return {
    index: 1,
    testId: `locust.${name}`,
    specPath: `locust/${slug(name)}`,
    title: `${name}: ${String(requestCount)} request(s), ${String(failedCount)} failed`,
    status,
    rawStatus: status === 'passed' ? 'failures=0' : `failures=${String(failures)}`,
    ...(Number.isFinite(average) ? { durationMs: Math.round(average) } : {}),
    startedAt: context.startedAt,
    flakiness: 'unknown',
    ...(status === 'failed'
      ? {
          error: {
            message: `${name} failed ${String(failedCount)} of ${String(requestCount)} requests`,
          },
        }
      : {}),
  };
}

export function parseLocustCsv(input: Uint8Array, context: ProducerContext): CanonicalRunResult {
  const lines = new TextDecoder()
    .decode(input)
    .split(/\r?\n/u)
    .filter((line) => line.trim() !== '');
  if (lines.length === 0) {
    throw new Error('document is not a Locust stats CSV: it is empty');
  }
  const columns = columnsOf(parseLine(lines[0] ?? ''));

  const attempts: CanonicalAttemptInput[] = [];
  const names: string[] = [];
  for (const line of lines.slice(1)) {
    const attempt = rowAttempt(parseLine(line), columns, context);
    if (attempt === null) continue;
    names.push(attempt.testId.slice('locust.'.length));
    attempts.push(attempt);
  }
  if (attempts.length === 0) {
    throw new Error('Locust stats CSV contains no request row');
  }

  return canonicalRunResult(
    {
      outcomes: attempts.map((attempt) => attempt.status),
      attempts,
      producer: 'locust',
      verifier: 'packages/reporter locust-csv',
      provenance: { names },
    },
    context,
  );
}

export const locustCsvAdapter: ProducerAdapter = {
  mediaType: 'text/csv',
  parse: parseLocustCsv,
};
