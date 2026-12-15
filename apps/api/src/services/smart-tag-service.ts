import { eq } from 'drizzle-orm';
import { smartTagRules } from '@lupin/db';
import { evaluateSmartTags, DEFAULT_SMART_TAG_RULES } from '@lupin/reporting';
import {
  SMART_TAGS,
  type SmartTagObservation,
  type SmartTagRules,
  type SmartTaggedTests,
} from '@lupin/shared-contracts';
import { belongsTo } from '../execution/insights.js';
import { readSince } from '../execution/trend.js';
import type { ExecutionTestResult, ExecutionStore } from '../execution/types.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * Smart tags for one project (QA OS W3).
 *
 * Observations come from the execution store's tests, with the current window and the window
 * before it separated so `new-failure` and `performance-anomaly` have a baseline to compare
 * against. The rules are the defaults in `@lupin/reporting` merged with this workspace's
 * overrides; this file neither restates a threshold nor invents a tag.
 */
export interface SmartTagServiceOptions extends ProjectRegistryServiceOptions {
  now?: () => Date;
}

const DAY_MS = 86_400_000;

const STATUS: Readonly<Record<string, SmartTagObservation['status']>> = {
  passed: 'passed',
  failed: 'failed',
  flaky: 'flaky',
  skipped: 'skipped',
  blocked: 'blocked',
  unknown: 'unknown',
};

function observationStatus(status: ExecutionTestResult['status']): SmartTagObservation['status'] {
  return STATUS[status] ?? 'unknown';
}

export async function loadSmartTagRules(
  options: Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>,
): Promise<SmartTagRules> {
  const rows = await options.db
    .select()
    .from(smartTagRules)
    .where(eq(smartTagRules.workspaceId, options.workspaceId));
  const rules: SmartTagRules = {
    flaky: { ...DEFAULT_SMART_TAG_RULES.flaky },
    'new-failure': { ...DEFAULT_SMART_TAG_RULES['new-failure'] },
    'always-failing': { ...DEFAULT_SMART_TAG_RULES['always-failing'] },
    slow: { ...DEFAULT_SMART_TAG_RULES.slow },
    'performance-anomaly': { ...DEFAULT_SMART_TAG_RULES['performance-anomaly'] },
  };
  for (const row of rows) {
    const tag = SMART_TAGS.find((candidate) => candidate === row.tag);
    if (tag === undefined) continue;
    rules[tag] = {
      enabled: row.enabled,
      thresholds: { ...DEFAULT_SMART_TAG_RULES[tag].thresholds, ...row.thresholds },
    };
  }
  return rules;
}

export async function saveSmartTagRules(
  options: Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>,
  rules: SmartTagRules,
): Promise<void> {
  for (const tag of SMART_TAGS) {
    const rule = rules[tag];
    await options.db
      .insert(smartTagRules)
      .values({
        workspaceId: options.workspaceId,
        tag,
        enabled: rule.enabled,
        thresholds: rule.thresholds,
      })
      .onConflictDoUpdate({
        target: [smartTagRules.workspaceId, smartTagRules.tag],
        set: { enabled: rule.enabled, thresholds: rule.thresholds, updatedAt: new Date() },
      });
  }
}

export async function projectSmartTags(
  options: SmartTagServiceOptions,
  store: ExecutionStore,
  projectId: string,
  days: number,
  now: Date,
): Promise<SmartTaggedTests> {
  const window = `${String(days)}d`;
  const windowStart = now.getTime() - days * DAY_MS;
  const baselineStart = windowStart - days * DAY_MS;
  const rules = await loadSmartTagRules(options);
  const { runs } = await readSince(store, options.workspaceId, baselineStart);
  const current: SmartTagObservation[] = [];
  const baseline: SmartTagObservation[] = [];
  for (const run of runs) {
    if (!belongsTo(run, projectId)) continue;
    const occurredAt = run.completedAt ?? run.startedAt ?? run.createdAt;
    const at = Date.parse(occurredAt);
    if (!Number.isFinite(at) || at < baselineStart) continue;
    const target = at >= windowStart ? current : baseline;
    for (const test of run.tests) {
      target.push({
        testId: test.stableId ?? test.id,
        title: test.title,
        status: observationStatus(test.status),
        durationMs: test.durationMs ?? null,
        occurredAt,
      });
    }
  }
  return {
    window,
    tests: evaluateSmartTags({ current, baseline, rules }),
    rules,
  };
}
