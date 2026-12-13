import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';

import { createMigratedDatabase } from './migrations.js';

/**
 * `quality_index_snapshots` against the real migration graph (W2).
 *
 * The table is one row per workspace, project, day and window, and the nightly writer
 * upserts it. This suite proves the boundary through PostgreSQL: a snapshot names a
 * registered workspace, one tenant's history is invisible to another, a re-run of the same
 * day replaces rather than duplicates, and a deleted project takes its snapshots with it.
 */

const WORKSPACE_A = 'ws-quality-index-a';
const WORKSPACE_B = 'ws-quality-index-b';
const PROJECT_A = '00000000-0000-4000-8000-0000000000a1';
const PROJECT_B = '00000000-0000-4000-8000-0000000000b1';

let client: PGlite;

beforeAll(async () => {
  client = await createMigratedDatabase();
  await client.query(
    `INSERT INTO workspaces (id, name, config_path, created_at)
     VALUES ($1, $2, $3, now()), ($4, $5, $6, now())`,
    [WORKSPACE_A, 'Quality Index A', '/a', WORKSPACE_B, 'Quality Index B', '/b'],
  );
  await client.query(
    `INSERT INTO projects (id, workspace_id, name, slug)
     VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)`,
    [
      PROJECT_A,
      WORKSPACE_A,
      'Project A',
      'project-a',
      PROJECT_B,
      WORKSPACE_B,
      'Project B',
      'project-b',
    ],
  );
}, 120_000);

afterAll(async () => {
  if (client) await client.close();
});

async function insertSnapshot(
  workspaceId: string,
  projectId: string,
  composite: number,
  day = '2026-12-12',
  window = '7d',
): Promise<void> {
  await client.query(
    `INSERT INTO quality_index_snapshots
       (workspace_id, project_id, day, window_key, index, composite, confidence)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [workspaceId, projectId, day, window, JSON.stringify({ window }), composite, 0.8],
  );
}

describe('quality index snapshots tenancy', () => {
  it('refuses a snapshot that names a workspace that does not exist', async () => {
    await expect(insertSnapshot('ws-quality-index-unregistered', PROJECT_A, 80)).rejects.toThrow();
  });

  it("keeps one workspace's history invisible to another", async () => {
    await insertSnapshot(WORKSPACE_A, PROJECT_A, 82);
    await insertSnapshot(WORKSPACE_B, PROJECT_B, 61);

    const inA = await client.query<{ composite: number }>(
      `SELECT composite FROM quality_index_snapshots WHERE workspace_id = $1`,
      [WORKSPACE_A],
    );
    const inB = await client.query<{ composite: number }>(
      `SELECT composite FROM quality_index_snapshots WHERE workspace_id = $1`,
      [WORKSPACE_B],
    );

    expect(inA.rows).toEqual([{ composite: 82 }]);
    expect(inB.rows).toEqual([{ composite: 61 }]);
  });

  it('upserts one row for a re-run of the same day and window', async () => {
    await client.query(
      `INSERT INTO quality_index_snapshots
         (workspace_id, project_id, day, window_key, index, composite, confidence)
       VALUES ($1, $2, '2026-12-13', '7d', '{}'::jsonb, 70, 0.9)
       ON CONFLICT (workspace_id, project_id, day, window_key)
       DO UPDATE SET composite = EXCLUDED.composite, confidence = EXCLUDED.confidence`,
      [WORKSPACE_A, PROJECT_A],
    );
    await client.query(
      `INSERT INTO quality_index_snapshots
         (workspace_id, project_id, day, window_key, index, composite, confidence)
       VALUES ($1, $2, '2026-12-13', '7d', '{}'::jsonb, 71, 0.95)
       ON CONFLICT (workspace_id, project_id, day, window_key)
       DO UPDATE SET composite = EXCLUDED.composite, confidence = EXCLUDED.confidence`,
      [WORKSPACE_A, PROJECT_A],
    );

    const rows = await client.query<{ composite: number; confidence: number }>(
      `SELECT composite, confidence FROM quality_index_snapshots
        WHERE workspace_id = $1 AND day = '2026-12-13' AND window_key = '7d'`,
      [WORKSPACE_A],
    );
    expect(rows.rows).toEqual([{ composite: 71, confidence: 0.95 }]);
  });

  it('keeps a 7d and a 30d snapshot of one day as two measurements', async () => {
    await insertSnapshot(WORKSPACE_A, PROJECT_A, 70, '2026-12-14', '7d');
    await insertSnapshot(WORKSPACE_A, PROJECT_A, 72, '2026-12-14', '30d');
    const rows = await client.query<{ window: string }>(
      `SELECT window_key AS window FROM quality_index_snapshots WHERE workspace_id = $1 AND day = '2026-12-14'`,
      [WORKSPACE_A],
    );
    expect(rows.rows.map((row) => row.window).sort()).toEqual(['30d', '7d']);
  });

  it('deletes a project’s snapshots when the project is deleted', async () => {
    await client.query(`DELETE FROM projects WHERE id = $1`, [PROJECT_B]);
    const rows = await client.query(
      `SELECT id FROM quality_index_snapshots WHERE project_id = $1`,
      [PROJECT_B],
    );
    expect(rows.rows).toEqual([]);
  });
});
