import type {
  SmartTag,
  SmartTagMatch,
  SmartTagObservation,
  SmartTagRule,
  SmartTagRules,
  SmartTaggedTest,
} from '@lupin/shared-contracts';

/**
 * Smart tags (QA OS W3): pure rules over a test's observations, with configurable thresholds.
 *
 * The evaluator reads only the window it is given and the baseline before it. A tag is not a
 * state stored somewhere else: it is a statement about evidence, and every tag carries the
 * reason and the moment it began so a person can check it rather than trust it.
 *
 * The five defaults:
 * - **flaky** — an outcome flip inside the window, or a test the producer marked flaky
 *   (passed on retry). The baseline is deliberately not counted; a test that retried once
 *   last month is not flaky today.
 * - **new-failure** — the latest run failed and the baseline holds no failure for the test.
 * - **always-failing** — every observation in the window failed, over at least three runs.
 * - **slow** — the latest duration is at or above the configured absolute ceiling.
 * - **performance-anomaly** — the latest duration is a multiple of the test's own baseline
 *   median, with at least three baseline durations to take a median from.
 */
export const DEFAULT_SMART_TAG_RULES: SmartTagRules = {
  flaky: { enabled: true, thresholds: { minFlips: 1 } },
  'new-failure': { enabled: true, thresholds: {} },
  'always-failing': { enabled: true, thresholds: { minRuns: 3 } },
  slow: { enabled: true, thresholds: { minSeconds: 300 } },
  'performance-anomaly': { enabled: true, thresholds: { multiple: 2, minRuns: 3 } },
};

export interface EvaluateSmartTagsInput {
  current: readonly SmartTagObservation[];
  /** The window before this one: evidence for "new" and for the anomaly median. */
  baseline?: readonly SmartTagObservation[];
  rules?: SmartTagRules;
}

interface Effective {
  testId: string;
  title: string;
  observations: SmartTagObservation[];
}

const effectiveStatus = (status: SmartTagObservation['status']): 'passed' | 'failed' | 'other' => {
  if (status === 'passed') return 'passed';
  if (status === 'failed' || status === 'flaky') return 'failed';
  return 'other';
};

const byTime = (left: SmartTagObservation, right: SmartTagObservation): number =>
  Date.parse(left.occurredAt) - Date.parse(right.occurredAt);

function groupByTest(observations: readonly SmartTagObservation[]): Map<string, Effective> {
  const groups = new Map<string, Effective>();
  for (const observation of observations) {
    const key = observation.testId;
    const group = groups.get(key) ?? {
      testId: key,
      title: observation.title ?? key,
      observations: [],
    };
    group.observations.push(observation);
    if (observation.title !== undefined) group.title = observation.title;
    groups.set(key, group);
  }
  for (const group of groups.values()) group.observations.sort(byTime);
  return groups;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

function ruleOf(rules: SmartTagRules, tag: SmartTag): SmartTagRule {
  return { ...DEFAULT_SMART_TAG_RULES[tag], ...rules[tag] };
}

function flakyMatch(
  group: Effective,
  relevant: readonly SmartTagObservation[],
  rule: SmartTagRule,
): SmartTagMatch | null {
  let flips = 0;
  let firstFlip: string | null = null;
  for (let index = 1; index < relevant.length; index += 1) {
    const before = effectiveStatus(relevant[index - 1]!.status);
    const after = effectiveStatus(relevant[index]!.status);
    if (before !== 'other' && after !== 'other' && before !== after) {
      flips += 1;
      firstFlip ??= relevant[index]!.occurredAt;
    }
  }
  const retried = group.observations.filter((observation) => observation.status === 'flaky');
  flips += retried.length;
  firstFlip ??= retried[0]?.occurredAt ?? null;
  if (flips < (rule.thresholds.minFlips ?? 1) || firstFlip === null) return null;
  return {
    tag: 'flaky',
    reason:
      retried.length > 0
        ? `passed on retry after a failure (${String(flips)} flip${flips === 1 ? '' : 's'})`
        : `${String(flips)} outcome flip${flips === 1 ? '' : 's'} in the window`,
    since: firstFlip,
  };
}

function newFailureMatch(
  group: Effective,
  last: SmartTagObservation,
  baselineGroup: Effective | undefined,
): SmartTagMatch | null {
  if (last.status !== 'failed' && last.status !== 'flaky') return null;
  const failedBefore = (baselineGroup?.observations ?? []).some(
    (observation) => observation.status === 'failed',
  );
  if (failedBefore) return null;
  const firstFailure = group.observations.find(
    (observation) => observation.status === 'failed' || observation.status === 'flaky',
  );
  return {
    tag: 'new-failure',
    reason: 'the baseline window carries no failure for this test',
    since: firstFailure!.occurredAt,
  };
}

function alwaysMatch(
  relevant: readonly SmartTagObservation[],
  rule: SmartTagRule,
): SmartTagMatch | null {
  if (relevant.length < (rule.thresholds.minRuns ?? 3)) return null;
  if (!relevant.every((observation) => observation.status === 'failed')) return null;
  return {
    tag: 'always-failing',
    reason: `failed in all ${String(relevant.length)} runs in the window`,
    since: relevant[0]!.occurredAt,
  };
}

function slowMatch(last: SmartTagObservation, rule: SmartTagRule): SmartTagMatch | null {
  if (typeof last.durationMs !== 'number') return null;
  const ceiling = (rule.thresholds.minSeconds ?? 300) * 1000;
  if (last.durationMs < ceiling) return null;
  return {
    tag: 'slow',
    reason: `${(last.durationMs / 1000).toFixed(0)}s is at or above the ${String(
      rule.thresholds.minSeconds ?? 300,
    )}s ceiling`,
    since: last.occurredAt,
  };
}

function anomalyMatch(
  last: SmartTagObservation,
  baselineGroup: Effective | undefined,
  rule: SmartTagRule,
): SmartTagMatch | null {
  const durations = (baselineGroup?.observations ?? [])
    .map((observation) => observation.durationMs)
    .filter(
      (duration): duration is number => duration !== null && duration !== undefined && duration > 0,
    );
  const baselineMedian = median(durations);
  if (durations.length < (rule.thresholds.minRuns ?? 3)) return null;
  if (baselineMedian === null) return null;
  if (typeof last.durationMs !== 'number') return null;
  if (last.durationMs < baselineMedian * (rule.thresholds.multiple ?? 2)) return null;
  return {
    tag: 'performance-anomaly',
    reason: `${(last.durationMs / baselineMedian).toFixed(1)}x the baseline median`,
    since: last.occurredAt,
  };
}

export function evaluateSmartTags(input: EvaluateSmartTagsInput): SmartTaggedTest[] {
  const rules = input.rules ?? DEFAULT_SMART_TAG_RULES;
  const current = groupByTest(input.current);
  const baseline = groupByTest(input.baseline ?? []);
  const tagged: SmartTaggedTest[] = [];

  for (const [testId, group] of current) {
    const last = group.observations[group.observations.length - 1]!;
    const relevant = group.observations.filter(
      (observation) => effectiveStatus(observation.status) !== 'other',
    );
    const matches = [
      flakyMatch(group, relevant, ruleOf(rules, 'flaky')),
      newFailureMatch(group, last, baseline.get(testId)),
      alwaysMatch(relevant, ruleOf(rules, 'always-failing')),
      slowMatch(last, ruleOf(rules, 'slow')),
      anomalyMatch(last, baseline.get(testId), ruleOf(rules, 'performance-anomaly')),
    ]
      .filter((match): match is SmartTagMatch => match !== null)
      .filter((match) => ruleOf(rules, match.tag).enabled);
    if (matches.length > 0) {
      tagged.push({ testId, title: group.title, tags: matches });
    }
  }

  return tagged.sort((left, right) => left.testId.localeCompare(right.testId));
}

export type {
  SmartTag,
  SmartTagMatch,
  SmartTagObservation,
  SmartTagRules,
  SmartTaggedTest,
} from '@lupin/shared-contracts';
