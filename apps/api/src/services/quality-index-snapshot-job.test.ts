import { describe, expect, it } from 'vitest';
import { projects, qualityIndexSnapshots } from '@lupin/db';
import type { ExecutionStore } from '../execution/types.js';
import { InMemoryExecutionStore } from '../execution/in-memory-execution-store.js';
import { migratedDatabase } from '../test-support/migrated-database.js';
import { snapshotQualityIndexes } from './quality-index-snapshot-job.js';

const PROJECT_A = '00000000-0000-4000-8000-0000000000a1';
const PROJECT_B = '00000000-0000-4000-8000-0000000000b1';
const FOREIGN = '00000000-0000-4000-8000-0000000000c1';
const NOW = () => new Date('2026-12-12T03:00:00.000Z');
const PROFILE = { detectorVersion: 1, ecosystem: null, language: null, packageManager: null };

describe('the quality index snapshot job', () => {
  it('writes one idempotent snapshot per project, for this workspace only', async () => {
    const { db, close } = await migratedDatabase();
    try {
      await db.insert(projects).values([
        { id: PROJECT_A, workspaceId: 'ws-1', name: 'A', slug: 'a', profile: PROFILE },
        { id: PROJECT_B, workspaceId: 'ws-1', name: 'B', slug: 'b', profile: PROFILE },
        { id: FOREIGN, workspaceId: 'ws-2', name: 'C', slug: 'c', profile: PROFILE },
      ]);
      const registry = { db, workspaceId: 'ws-1', viewFor: () => ({}) } as never;
      const options = { registry, store: new InMemoryExecutionStore(), now: NOW };

      expect(await snapshotQualityIndexes(options)).toEqual({ written: 2, failed: 0 });
      const rows = await db.select().from(qualityIndexSnapshots);
      expect(rows).toHaveLength(2);
      expect(rows.every((row) => row.workspaceId === 'ws-1')).toBe(true);
      expect(rows.every((row) => row.day === '2026-12-12')).toBe(true);
      expect(rows.every((row) => row.windowKey === '7d')).toBe(true);

      // A re-run for the same day is an update, not a second reading.
      expect(await snapshotQualityIndexes(options)).toEqual({ written: 2, failed: 0 });
      expect(await db.select().from(qualityIndexSnapshots)).toHaveLength(2);
    } finally {
      await close();
    }
  });

  it('counts and logs a failed project without stopping the others', async () => {
    const { db, close } = await migratedDatabase();
    try {
      await db
        .insert(projects)
        .values([{ id: PROJECT_A, workspaceId: 'ws-1', name: 'A', slug: 'a', profile: PROFILE }]);
      const broken = {
        listRuns: async () => {
          throw new Error('the store is down');
        },
      } as unknown as ExecutionStore;
      const logs: Array<{ message: string; fields: Record<string, unknown> }> = [];
      const result = await snapshotQualityIndexes({
        registry: { db, workspaceId: 'ws-1', viewFor: () => ({}) } as never,
        store: broken,
        now: NOW,
        log: (message, fields) => logs.push({ message, fields }),
      });
      expect(result).toEqual({ written: 0, failed: 1 });
      expect(logs).toHaveLength(1);
      expect(logs[0]?.message).toMatch(/snapshot failed/iu);
      expect(logs[0]?.fields['projectId']).toBe(PROJECT_A);
      expect(await db.select().from(qualityIndexSnapshots)).toHaveLength(0);
    } finally {
      await close();
    }
  });
});
