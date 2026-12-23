import type { ExecutionStore } from '../execution/types.js';
import { listProjects, type ProjectRegistryServiceOptions } from './project-registry-service.js';
import { projectQualityIndex } from './quality-index-service.js';
import { recordQualityIndexSnapshot } from './quality-index-snapshot-service.js';
import { evaluateProjectAlerts } from './alert-service.js';

/**
 * The nightly Quality Index write (W2): one snapshot per project, for today.
 *
 * The writer upserts on (workspace, project, day, window), so running the job twice in one
 * day is one row rather than two readings. A project whose computation fails is counted and
 * logged; one broken repository must not stop the other projects' history, and a failure
 * that nothing logged would be a snapshot silently missing from the trend.
 */
export interface QualityIndexSnapshotJobOptions {
  registry: ProjectRegistryServiceOptions;
  store: ExecutionStore;
  /** The window the index is computed over; the API's default is 7 days. */
  days?: number;
  now?: () => Date;
  log?: (message: string, fields: Record<string, unknown>) => void;
}

export interface QualityIndexSnapshotJobResult {
  written: number;
  failed: number;
}

export async function snapshotQualityIndexes(
  options: QualityIndexSnapshotJobOptions,
): Promise<QualityIndexSnapshotJobResult> {
  const now = options.now?.() ?? new Date();
  const days = options.days ?? 7;
  const projects = await listProjects(options.registry);
  let written = 0;
  let failed = 0;
  for (const project of projects) {
    try {
      const index = await projectQualityIndex(
        options.registry,
        options.store,
        project.id,
        days,
        now,
      );
      await recordQualityIndexSnapshot(options.registry, project.id, index, now);
      if (index.composite !== null) {
        await evaluateProjectAlerts(options.registry, project.id, index.composite, now);
      }
      written += 1;
    } catch (error) {
      failed += 1;
      options.log?.('a quality index snapshot failed', {
        projectId: project.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { written, failed };
}
