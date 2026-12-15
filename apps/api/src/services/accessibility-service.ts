import { and, eq } from 'drizzle-orm';
import { healthFindings } from '@lupin/db';
import type { AccessibilityFindingRow, AccessibilitySummary } from '@lupin/shared-contracts';
import { effectiveState } from './repo-health-service.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * The accessibility slice of a project's health findings (QA OS W5).
 *
 * The rows are the ones the axe ingestion already stored under
 * `dimension = accessibility`; nothing here re-reads an axe report. A suppressed or accepted
 * row past its expiry is counted as open through the same `effectiveState` the grade uses, so
 * the page cannot show a closed finding the grade still counts.
 */
const SEVERITY_RANK: Readonly<Record<string, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

type Counted = 'open' | 'accepted' | 'suppressed';

interface Group {
  ruleId: string;
  severity: AccessibilityFindingRow['severity'];
  path: string | null;
  open: number;
  accepted: number;
  suppressed: number;
}

function counted(state: string): Counted | null {
  if (state === 'open' || state === 'accepted' || state === 'suppressed') return state;
  return null;
}

export async function projectAccessibility(
  options: Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>,
  projectId: string,
  branch: string,
  now: Date,
): Promise<AccessibilitySummary> {
  const findings = await options.db
    .select()
    .from(healthFindings)
    .where(
      and(
        eq(healthFindings.workspaceId, options.workspaceId),
        eq(healthFindings.projectId, projectId),
        eq(healthFindings.branch, branch),
        eq(healthFindings.dimension, 'accessibility'),
      ),
    );
  const totals = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  const groups = new Map<string, Group>();
  for (const finding of findings) {
    const state = counted(effectiveState(finding.state, finding.triageExpiresAt, now));
    if (state === null) continue;
    const key = `${finding.ruleId}\u0000${finding.severity}\u0000${finding.path ?? ''}`;
    const group = groups.get(key) ?? {
      ruleId: finding.ruleId,
      severity: finding.severity as Group['severity'],
      path: finding.path,
      open: 0,
      accepted: 0,
      suppressed: 0,
    };
    group[state] += 1;
    groups.set(key, group);
    if (state === 'open' && finding.severity in totals) {
      totals[finding.severity as keyof typeof totals] += 1;
    }
  }
  const rows = [...groups.values()].sort((left, right) => {
    const rank = (SEVERITY_RANK[left.severity] ?? 9) - (SEVERITY_RANK[right.severity] ?? 9);
    if (rank !== 0) return rank;
    return `${left.ruleId}:${left.path ?? ''}`.localeCompare(`${right.ruleId}:${right.path ?? ''}`);
  });
  return { branch, totals, rows };
}
