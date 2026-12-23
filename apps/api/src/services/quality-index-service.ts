import { qualityIndex, type QualityReadingInput } from '@lupin/reporting';
import type { QualityDimensionId, QualityIndex, QualityPortfolio } from '@lupin/shared-contracts';
import { belongsTo } from '../execution/insights.js';
import { readSince } from '../execution/trend.js';
import type { ExecutionRun, ExecutionStore } from '../execution/types.js';
import { listProjects, type ProjectRegistryServiceOptions } from './project-registry-service.js';
import { gatherPulse, type PulseOptions } from './quality-pulse-service.js';

/**
 * Assembles the Quality Index's readings for one project (QA OS W2).
 *
 * This is a **reader**, not a second model: `qualityIndex` in `@lupin/reporting` owns the
 * metric table and the arithmetic, and this gathers what the stores already hold. The pulse
 * service supplies stability (pass, flake, failing tests) and coverage; the execution store
 * supplies run and queue durations. A reading the API cannot derive is left `null`, so the
 * dimension is `unknown` rather than a number invented here.
 *
 * Speed is measured on completed runs in the window: p50 and p95 of `summary.durationMs`
 * (milliseconds in the store, seconds in the metric), and the median wait between the run
 * being created and starting. A run with no duration contributes to neither.
 */

const DAY_MS = 86_400_000;

function percentile(sorted: readonly number[], fraction: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.floor(fraction * sorted.length));
  return sorted[index] ?? null;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const seconds = (milliseconds: number | null): number | null =>
  milliseconds === null ? null : Math.round(milliseconds / 100) / 10;

const completedDurations = (runs: readonly ExecutionRun[]): number[] =>
  runs
    .map((run) => run.summary.durationMs)
    .filter((value): value is number => value !== null && value > 0);

const queueWaits = (runs: readonly ExecutionRun[]): number[] =>
  runs
    .map((run) => {
      if (run.startedAt === null) return null;
      const wait = Date.parse(run.startedAt) - Date.parse(run.createdAt);
      return Number.isFinite(wait) && wait >= 0 ? wait : null;
    })
    .filter((value): value is number => value !== null);

export async function projectQualityIndex(
  options: PulseOptions,
  store: ExecutionStore,
  projectId: string,
  days: number,
  now: Date,
): Promise<QualityIndex> {
  const window = `${String(days)}d`;
  const pulse = await gatherPulse(options, store, projectId, days, now);
  const start = now.getTime() - days * DAY_MS;
  const { runs } = await readSince(store, options.workspaceId, start);
  const mine = runs.filter((run) => belongsTo(run, projectId) && Date.parse(run.createdAt) > start);
  const durations = completedDurations(mine).sort((a, b) => a - b);
  const waits = queueWaits(mine);

  const readings: QualityReadingInput[] = [
    { key: 'stability.passRate', value: pulse.passRate.current, window },
    { key: 'stability.flakeRate', value: pulse.flakyRate.current, window },
    { key: 'stability.failingTests', value: pulse.failingTests.current, window },
    {
      key: 'speed.p50RunSeconds',
      value: seconds(percentile(durations, 0.5)),
      window,
    },
    {
      key: 'speed.p95RunSeconds',
      value: seconds(percentile(durations, 0.95)),
      window,
    },
    {
      key: 'speed.queueWaitSeconds',
      value: seconds(median(waits)),
      window,
    },
    { key: 'confidence.coverage', value: pulse.coverage.current, window },
  ];

  return qualityIndex({ readings, window });
}

/**
 * The whole workspace's index in one read (W2): every project's composite, with the best
 * and worst measured project named.
 *
 * Best and worst are chosen among projects the window *measured*. A project with no reading
 * is listed with `composite: null` but cannot be "worst" — an unmeasured project is not a
 * zero, and ranking one above a measured 20 would reward not being measured.
 */
export async function portfolioQualityIndex(
  options: ProjectRegistryServiceOptions,
  store: ExecutionStore,
  days: number,
  now: Date,
): Promise<QualityPortfolio> {
  const window = `${String(days)}d`;
  const projects = await listProjects(options);
  const rows = [];
  for (const project of projects) {
    const index = await projectQualityIndex(options, store, project.id, days, now);
    const dimensions = Object.fromEntries(
      index.dimensions.map((dimension) => [dimension.dimension, dimension.score]),
    ) as Record<QualityDimensionId, number | null>;
    rows.push({
      projectId: project.id,
      name: project.name,
      composite: index.composite,
      confidence: index.confidence,
      dimensions,
    });
  }
  const ranked = rows
    .filter((row) => row.composite !== null)
    .sort((left, right) => (right.composite ?? 0) - (left.composite ?? 0));
  rows.sort((left, right) => {
    if (left.composite === null && right.composite === null)
      return left.name.localeCompare(right.name);
    if (left.composite === null) return 1;
    if (right.composite === null) return -1;
    return right.composite - left.composite;
  });
  return {
    window,
    projects: rows,
    best: ranked[0]?.projectId ?? null,
    worst: ranked.at(-1)?.projectId ?? null,
  };
}
