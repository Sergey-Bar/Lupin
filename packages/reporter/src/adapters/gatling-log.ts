import type { CanonicalRunResult } from '@lupin/shared-contracts';
import { canonicalRunResult, type CanonicalAttemptInput } from '../canonical-run-result.js';
import type { ProducerAdapter, ProducerContext } from '../adapter.js';

/**
 * Gatling's text `simulation.log` on the test door: one attempt per request name.
 *
 * Gatling 3.10 writes tab-separated `REQUEST` lines (`REQUEST  group  name  start  end
 * status  message`); the duration is `end - start`, the status is `OK` or `KO`, and a name
 * with any `KO` fails. Newer Gatling releases write a binary log, which this adapter
 * deliberately does not guess at: the recipe pins 3.10.5 so the format and the reader agree.
 */
export const GATLING_LOG_ADAPTER_VERSION = '1';

interface RequestGroup {
  name: string;
  durations: number[];
  failures: number;
  messages: Set<string>;
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, '-')
      .replaceAll(/^-+|-+$/gu, '') || 'request'
  );
}

/** One REQUEST line, folded into its request group. */
function recordRequest(line: string, groups: Map<string, RequestGroup>): void {
  const fields = line.split('\t');
  if (fields[0] !== 'REQUEST') return;
  const name = fields[2] ?? '';
  if (name === '') return;
  const start = Number(fields[3]);
  const end = Number(fields[4]);
  const status = fields[5] ?? '';
  const message = fields.slice(6).join('\t').trim();
  let group = groups.get(name);
  if (group === undefined) {
    group = { name, durations: [], failures: 0, messages: new Set() };
    groups.set(name, group);
  }
  if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
    group.durations.push(end - start);
  }
  if (status === 'OK') return;
  group.failures += 1;
  if (message !== '') group.messages.add(message);
}

/** One request group as an attempt: failed when any request was KO. */
function attemptFor(group: RequestGroup, context: ProducerContext): CanonicalAttemptInput {
  const total = group.durations.length;
  const durationMs =
    total === 0
      ? undefined
      : Math.round(group.durations.reduce((sum, value) => sum + value, 0) / total);
  const status = group.failures === 0 ? 'passed' : 'failed';
  return {
    index: 1,
    testId: `gatling.${group.name}`,
    specPath: `gatling/${slug(group.name)}`,
    title: `${group.name}: ${String(total)} request(s), ${String(group.failures)} failed`,
    status,
    rawStatus: status === 'passed' ? 'OK' : 'KO',
    ...(durationMs === undefined ? {} : { durationMs }),
    startedAt: context.startedAt,
    flakiness: 'unknown',
    ...(status === 'failed'
      ? {
          error: {
            message:
              group.messages.size === 0
                ? `${group.name} had a KO request`
                : [...group.messages].join('\n'),
          },
        }
      : {}),
  };
}

export function parseGatlingLog(input: Uint8Array, context: ProducerContext): CanonicalRunResult {
  const text = new TextDecoder().decode(input);
  if (!/^RUN\t/mu.test(text) && !/^REQUEST\t/mu.test(text)) {
    throw new Error('document is not a Gatling simulation.log');
  }
  const groups = new Map<string, RequestGroup>();
  for (const line of text.split(/\r?\n/u)) recordRequest(line, groups);
  if (groups.size === 0) {
    throw new Error('Gatling simulation.log contains no request');
  }

  const attempts = [...groups.values()].map((group) => attemptFor(group, context));
  return canonicalRunResult(
    {
      outcomes: attempts.map((attempt) => attempt.status),
      attempts,
      producer: 'gatling',
      verifier: 'packages/reporter gatling-log',
      provenance: { names: [...groups.keys()] },
    },
    context,
  );
}

export const gatlingLogAdapter: ProducerAdapter = {
  mediaType: 'text/plain',
  parse: parseGatlingLog,
};
