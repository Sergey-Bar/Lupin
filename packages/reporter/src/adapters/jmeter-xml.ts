import type { CanonicalRunResult } from '@lupin/shared-contracts';
import { canonicalRunResult, type CanonicalAttemptInput } from '../canonical-run-result.js';
import type { ProducerAdapter, ProducerContext } from '../adapter.js';

/**
 * JMeter JTL on the test door: one attempt per sampler **label**, not per sample.
 *
 * A plan of any size writes tens of thousands of samples, and one attempt per sample would
 * fill the run with rows nobody reads. The label is the unit a person names and acts on, so
 * the adapter aggregates by it: any failed sample fails the label, the duration is the mean,
 * and the error carries the response codes that failed. The producer's summary is the
 * evidence; the samples stay in the JTL the recording pins.
 *
 * XML, because the runner asks JMeter for `jmeter.save.saveservice.output_format=xml`; CSV is
 * a different file with the same name and would need its own adapter, not a guess.
 */
export const JMETER_XML_ADAPTER_VERSION = '1';

interface LabelGroup {
  label: string;
  durations: number[];
  failures: number;
  codes: Set<string>;
  messages: Set<string>;
}

/** The five entities JMeter escapes, and nothing else. */
function decode(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&#10;', '\n')
    .replaceAll('&amp;', '&');
}

function attribute(attributes: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'u').exec(attributes);
  return match?.[1] === undefined ? null : decode(match[1]);
}

/** A label as a relative path segment: lower case, non-alphanumerics collapsed. */
function slug(label: string): string {
  return (
    label
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, '-')
      .replaceAll(/^-+|-+$/gu, '') || 'sample'
  );
}

/** One sample element, folded into its label group. */
function recordSample(attributes: string, groups: Map<string, LabelGroup>): void {
  const label = attribute(attributes, 'lb') ?? 'unnamed';
  const succeeded = attribute(attributes, 's') === 'true';
  const duration = Number(attribute(attributes, 't'));
  const code = attribute(attributes, 'rc');
  const message = attribute(attributes, 'rm');
  let group = groups.get(label);
  if (group === undefined) {
    group = { label, durations: [], failures: 0, codes: new Set(), messages: new Set() };
    groups.set(label, group);
  }
  if (Number.isFinite(duration)) group.durations.push(duration);
  if (succeeded) return;
  group.failures += 1;
  if (code !== null) group.codes.add(code);
  if (message !== null && message !== '') group.messages.add(message);
}

/** One label as an attempt: failed when any sample under it failed. */
function attemptFor(group: LabelGroup, context: ProducerContext): CanonicalAttemptInput {
  const total = group.durations.length;
  const durationMs =
    total === 0
      ? undefined
      : Math.round(group.durations.reduce((sum, value) => sum + value, 0) / total);
  const status = group.failures === 0 ? 'passed' : 'failed';
  const codes = [...group.codes].join(', ');
  const detail = [...group.messages].join('; ');
  return {
    index: 1,
    testId: `jmeter.${group.label}`,
    specPath: `jmeter/${slug(group.label)}`,
    title: `${group.label}: ${String(total)} sample(s), ${String(group.failures)} failed`,
    status,
    rawStatus: status === 'passed' ? 's=true' : 's=false',
    ...(durationMs === undefined ? {} : { durationMs }),
    startedAt: context.startedAt,
    flakiness: 'unknown',
    ...(status === 'failed'
      ? {
          error: {
            message: [codes === '' ? 'a sample failed' : `response code ${codes}`, detail]
              .filter((part) => part !== '')
              .join('\n'),
          },
        }
      : {}),
  };
}

export function parseJmeterXml(input: Uint8Array, context: ProducerContext): CanonicalRunResult {
  const document = new TextDecoder().decode(input);
  if (!/<testResults\b/iu.test(document)) {
    throw new Error('document is not a JMeter JTL: no testResults element');
  }
  const groups = new Map<string, LabelGroup>();
  for (const match of document.matchAll(/<(?:httpSample|sample)\b([^>]*)>/giu)) {
    recordSample(match[1] ?? '', groups);
  }
  if (groups.size === 0) {
    throw new Error('JMeter JTL contains no sample');
  }

  const attempts = [...groups.values()].map((group) => attemptFor(group, context));
  return canonicalRunResult(
    {
      outcomes: attempts.map((attempt) => attempt.status),
      attempts,
      producer: 'jmeter',
      verifier: 'packages/reporter jmeter-xml',
      provenance: { labels: [...groups.keys()] },
    },
    context,
  );
}

export const jmeterXmlAdapter: ProducerAdapter = {
  mediaType: 'application/xml',
  parse: parseJmeterXml,
};
