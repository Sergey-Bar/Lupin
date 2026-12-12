import { and, asc, eq, gte } from 'drizzle-orm';
import { qualityIndexSnapshots } from '@lupin/db';
import type { QualityIndex } from '@lupin/shared-contracts';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * Reads and writes the daily Quality Index history (W2).
 *
 * The night's job calls `recordQualityIndexSnapshot` once per project; the unique key on
 * (workspace, project, day, window) makes a re-run an update rather than a second reading,
 * which is what lets the job be retried safely. The history read is what the Home trend and
 * the dimension page chart, so it returns only the columns a chart needs.
 */

type Options = Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>;

/** The UTC day, `YYYY-MM-DD`, which is the snapshot's key rather than a timestamp. */
export function dayOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}

export interface QualityIndexHistoryPoint {
  day: string;
  window: string;
  composite: number | null;
  confidence: number;
}

export async function recordQualityIndexSnapshot(
  options: Options,
  projectId: string,
  index: QualityIndex,
  at: Date,
): Promise<void> {
  const values = {
    workspaceId: options.workspaceId,
    projectId,
    day: dayOf(at),
    windowKey: index.window,
    index: index as unknown as Record<string, unknown>,
    composite: index.composite,
    confidence: index.confidence,
  };
  await options.db
    .insert(qualityIndexSnapshots)
    .values(values)
    .onConflictDoUpdate({
      target: [
        qualityIndexSnapshots.workspaceId,
        qualityIndexSnapshots.projectId,
        qualityIndexSnapshots.day,
        qualityIndexSnapshots.windowKey,
      ],
      set: {
        index: values.index,
        composite: values.composite,
        confidence: values.confidence,
      },
    });
}

/** The snapshots since a UTC day, oldest first, one per day for the requested window. */
export async function readQualityIndexHistory(
  options: Options,
  projectId: string,
  sinceDay: string,
  window: string,
  limit = 90,
): Promise<QualityIndexHistoryPoint[]> {
  const rows = await options.db
    .select({
      day: qualityIndexSnapshots.day,
      window: qualityIndexSnapshots.windowKey,
      composite: qualityIndexSnapshots.composite,
      confidence: qualityIndexSnapshots.confidence,
    })
    .from(qualityIndexSnapshots)
    .where(
      and(
        eq(qualityIndexSnapshots.workspaceId, options.workspaceId),
        eq(qualityIndexSnapshots.projectId, projectId),
        eq(qualityIndexSnapshots.windowKey, window),
        gte(qualityIndexSnapshots.day, sinceDay),
      ),
    )
    .orderBy(asc(qualityIndexSnapshots.day))
    .limit(Math.min(Math.max(limit, 1), 366));
  return rows.map((row) => ({
    day: row.day,
    window: row.window,
    composite: row.composite,
    confidence: row.confidence,
  }));
}
