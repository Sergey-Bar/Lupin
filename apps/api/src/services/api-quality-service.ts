import type { ApiQuality, ApiQualityCollection } from '@lupin/shared-contracts';
import { belongsTo } from '../execution/insights.js';
import { readSince } from '../execution/trend.js';
import type { ExecutionRun, ExecutionTestResult, ExecutionStore } from '../execution/types.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * API quality for one project (QA OS W5): the collection recipes that ran, their assertion
 * pass rate and the response-time tail.
 *
 * The recipe a run used is the runner's own `configuration.recipe`, not the report's
 * `framework`: Newman, Bruno, Pact, Schemathesis and Dredd all end in one adapter or another,
 * and the framework therefore cannot tell them apart. A run outside the set is not an API
 * collection and is not counted.
 */
const DAY_MS = 86_400_000;
const API_RECIPES = new Set(['newman', 'bruno', 'pact', 'schemathesis', 'dredd']);

interface Collection {
  runs: number;
  tests: number;
  passed: number;
  failed: number;
  durations: number[];
  lastRunAt: string | null;
}

function recipeOf(run: ExecutionRun): string | null {
  const recipe = run.configuration['recipe'];
  return typeof recipe === 'string' ? recipe : null;
}

function percentile(values: readonly number[], fraction: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return Math.round(sorted[index] as number);
}

function emptyGroup(): Collection {
  return { runs: 0, tests: 0, passed: 0, failed: 0, durations: [], lastRunAt: null };
}

function addTests(group: Collection, tests: readonly ExecutionTestResult[]): void {
  for (const test of tests) {
    group.tests += 1;
    if (test.status === 'passed') group.passed += 1;
    if (test.status === 'failed') group.failed += 1;
    if (test.durationMs !== null && test.durationMs !== undefined && test.durationMs > 0) {
      group.durations.push(test.durationMs);
    }
  }
}

function rowOf(recipe: string, group: Collection): ApiQualityCollection {
  return {
    recipe,
    runs: group.runs,
    tests: group.tests,
    passed: group.passed,
    failed: group.failed,
    passRate: group.tests === 0 ? 0 : group.passed / group.tests,
    p95Ms: percentile(group.durations, 0.95),
    lastRunAt: group.lastRunAt,
  };
}

export async function projectApiQuality(
  options: ProjectRegistryServiceOptions,
  store: ExecutionStore,
  projectId: string,
  days: number,
  now: Date,
): Promise<ApiQuality> {
  const window = `${String(days)}d`;
  const windowStart = now.getTime() - days * DAY_MS;
  const { runs } = await readSince(store, options.workspaceId, windowStart);
  const groups = new Map<string, Collection>();
  for (const run of runs) {
    if (!belongsTo(run, projectId)) continue;
    const recipe = recipeOf(run);
    if (recipe === null || !API_RECIPES.has(recipe)) continue;
    const occurredAt = run.completedAt ?? run.startedAt ?? run.createdAt;
    if (Date.parse(occurredAt) < windowStart) continue;
    const group = groups.get(recipe) ?? emptyGroup();
    group.runs += 1;
    if (group.lastRunAt === null || occurredAt > group.lastRunAt) group.lastRunAt = occurredAt;
    addTests(group, run.tests);
    groups.set(recipe, group);
  }

  const collections = [...groups.entries()]
    .map(([recipe, group]) => rowOf(recipe, group))
    .sort((left, right) => left.recipe.localeCompare(right.recipe));
  return { window, collections };
}
