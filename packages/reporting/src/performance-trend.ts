import type { TestPerformance, TestPerformanceObservation } from '@lupin/shared-contracts';

/**
 * Test duration trends (QA OS W5): p50/p95/p99 for the window, and a regression only when
 * both windows carry enough samples.
 *
 * A percentile over three runs is noise, and a regression computed from it is a false alarm
 * with a number attached. `minSamples` is the floor for a regression; below it the current
 * percentiles are still shown and `changeRatio` is null. The comparison is the test against
 * its own previous window, never one test against another: a slow test that is always slow
 * is a budget conversation, not a regression.
 */
export const PERFORMANCE_MIN_SAMPLES = 5;
export const PERFORMANCE_REGRESSION_MULTIPLE = 1.5;

export interface PerformanceTrendInput {
  current: readonly TestPerformanceObservation[];
  previous?: readonly TestPerformanceObservation[];
  minSamples?: number;
  regressionMultiple?: number;
}

interface Group {
  testId: string;
  title: string;
  durations: number[];
}

function percentile(sorted: readonly number[], fraction: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index] as number;
}

function group(observations: readonly TestPerformanceObservation[]): Map<string, Group> {
  const groups = new Map<string, Group>();
  for (const observation of observations) {
    if (!Number.isFinite(observation.durationMs) || observation.durationMs <= 0) continue;
    const existing = groups.get(observation.testId) ?? {
      testId: observation.testId,
      title: observation.title ?? observation.testId,
      durations: [],
    };
    if (observation.title !== undefined) existing.title = observation.title;
    existing.durations.push(observation.durationMs);
    groups.set(observation.testId, existing);
  }
  for (const value of groups.values()) value.durations.sort((left, right) => left - right);
  return groups;
}

const rounded = (value: number): number => Math.round(value);

function rowFor(
  testId: string,
  current: Group,
  previous: Group | undefined,
  minSamples: number,
  multiple: number,
): TestPerformance {
  const p50 = percentile(current.durations, 0.5);
  const p95 = percentile(current.durations, 0.95);
  const p99 = percentile(current.durations, 0.99);
  const previousP95 = previous === undefined ? null : percentile(previous.durations, 0.95);
  const enough =
    current.durations.length >= minSamples &&
    previous !== undefined &&
    previous.durations.length >= minSamples &&
    previousP95 !== null &&
    previousP95 > 0;
  const changeRatio = enough && previousP95 !== null ? p95 / previousP95 : null;
  return {
    testId,
    title: current.title,
    samples: current.durations.length,
    p50Ms: rounded(p50),
    p95Ms: rounded(p95),
    p99Ms: rounded(p99),
    previousP95Ms: previousP95 === null ? null : rounded(previousP95),
    changeRatio: changeRatio === null ? null : Math.round(changeRatio * 100) / 100,
    regression: changeRatio !== null && changeRatio >= multiple,
  };
}

export function performanceTrend(input: PerformanceTrendInput): TestPerformance[] {
  const minSamples = input.minSamples ?? PERFORMANCE_MIN_SAMPLES;
  const multiple = input.regressionMultiple ?? PERFORMANCE_REGRESSION_MULTIPLE;
  const current = group(input.current);
  const previous = group(input.previous ?? []);
  const rows = [...current].map(([testId, value]) =>
    rowFor(testId, value, previous.get(testId), minSamples, multiple),
  );
  return rows.sort((left, right) => right.p95Ms! - left.p95Ms!);
}
