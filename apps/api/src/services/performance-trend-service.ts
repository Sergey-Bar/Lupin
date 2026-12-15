import { performanceTrend } from '@lupin/reporting';
import type { TestPerformanceObservation, TestPerformanceResponse } from '@lupin/shared-contracts';
import { belongsTo } from '../execution/insights.js';
import { readSince } from '../execution/trend.js';
import type { ExecutionRun, ExecutionStore } from '../execution/types.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * The duration trend of a project's tests (QA OS W5).
 *
 * Current and previous window are separated by when the run finished, and only tests that
 * carried a positive duration are observations — a skipped test's zero is not a fast test.
 * The model is `performanceTrend` in `@lupin/reporting`; this gathers.
 */
const DAY_MS = 86_400_000;

interface Split {
  current: TestPerformanceObservation[];
  previous: TestPerformanceObservation[];
}

function observationsOf(
  run: ExecutionRun,
  projectId: string,
  previousStart: number,
  windowStart: number,
): Split {
  if (!belongsTo(run, projectId)) return { current: [], previous: [] };
  const occurredAt = run.completedAt ?? run.startedAt ?? run.createdAt;
  const time = Date.parse(occurredAt);
  if (!Number.isFinite(time) || time < previousStart) return { current: [], previous: [] };
  const observations: TestPerformanceObservation[] = [];
  for (const test of run.tests) {
    if (test.durationMs === null || test.durationMs === undefined || test.durationMs <= 0) {
      continue;
    }
    observations.push({
      testId: test.stableId ?? test.id,
      title: test.title,
      durationMs: test.durationMs,
      occurredAt,
    });
  }
  return time >= windowStart
    ? { current: observations, previous: [] }
    : { current: [], previous: observations };
}

export async function projectPerformanceTrend(
  options: ProjectRegistryServiceOptions,
  store: ExecutionStore,
  projectId: string,
  days: number,
  now: Date,
): Promise<TestPerformanceResponse> {
  const window = `${String(days)}d`;
  const windowStart = now.getTime() - days * DAY_MS;
  const previousStart = windowStart - days * DAY_MS;
  const { runs } = await readSince(store, options.workspaceId, previousStart);
  const current: TestPerformanceObservation[] = [];
  const previous: TestPerformanceObservation[] = [];
  for (const run of runs) {
    const split = observationsOf(run, projectId, previousStart, windowStart);
    current.push(...split.current);
    previous.push(...split.previous);
  }
  return { window, tests: performanceTrend({ current, previous }) };
}
