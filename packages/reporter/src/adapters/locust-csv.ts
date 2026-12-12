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

/** One CSV line, honouring quoted fields and doubled quotes. */
function parseLine(line: string): string[] {
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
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
      .replaceAll(/^-+|-+$/gu, '') || 'request'
  );
}

export function parseLocustCsv(input: Uint8Array, context: ProducerContext): CanonicalRunResult {
  const lines = new TextDecoder()
    .decode(input)
    .split(/\r?\n/u)
    .filter((line) => line.trim() !== '');
  if (lines.length === 0) {
    throw new Error('document is not a Locust stats CSV: it is empty');
  }
  const header = parseLine(lines[0] ?? '');
  const index = (name: string): number => header.indexOf(name);
  const nameAt = index('Name');
  const requestsAt = index('Request Count');
  const failuresAt = index('Failure Count');
  const averageAt = index('Average Response Time');
  if (nameAt === -1 || requestsAt === -1 || failuresAt === -1 || averageAt === -1) {
    throw new Error('document is not a Locust stats CSV: its header is not the stats columns');
  }

  const attempts: CanonicalAttemptInput[] = [];
  const names: string[] = [];
  for (const line of lines.slice(1)) {
    const fields = parseLine(line);
    const name = fields[nameAt]?.trim() ?? '';
    if (name === '' || name === 'Aggregated') continue;
    const requests = Number(fields[requestsAt]);
    const failures = Number(fields[failuresAt]);
    const average = Number(fields[averageAt]);
    const status = Number.isFinite(failures) && failures > 0 ? 'failed' : 'passed';
    names.push(name);
    attempts.push({
      index: 1,
      testId: `locust.${name}`,
      specPath: `locust/${slug(name)}`,
      title: `${name}: ${String(Number.isFinite(requests) ? requests : 0)} request(s), ${String(
        Number.isFinite(failures) ? failures : 0,
      )} failed`,
      status,
      rawStatus: status === 'passed' ? 'failures=0' : `failures=${String(failures)}`,
      ...(Number.isFinite(average) ? { durationMs: Math.round(average) } : {}),
      startedAt: context.startedAt,
      flakiness: 'unknown',
      ...(status === 'failed'
        ? {
            error: {
              message: `${name} failed ${String(failures)} of ${String(requests)} requests`,
            },
          }
        : {}),
    });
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
