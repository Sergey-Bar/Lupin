import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';

import { createMigratedDatabase } from './migrations.js';

/** `dashboards` against the real migration graph (W6): tenant boundary, slug and cascade. */
const WORKSPACE_A = 'ws-dashboards-a';
const WORKSPACE_B = 'ws-dashboards-b';
const PROJECT_A = '00000000-0000-4000-8000-0000000000a1';
const PROJECT_B = '00000000-0000-4000-8000-0000000000b1';

let client: PGlite;

beforeAll(async () => {
  client = await createMigratedDatabase();
  await client.query(
    `INSERT INTO workspaces (id, name, config_path, created_at)
     VALUES ($1, $2, $3, now()), ($4, $5, $6, now())`,
    [WORKSPACE_A, 'Dashboards A', '/a', WORKSPACE_B, 'Dashboards B', '/b'],
  );
  await client.query(
    `INSERT INTO projects (id, workspace_id, name, slug)
     VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)`,
    [PROJECT_A, WORKSPACE_A, 'A', 'a', PROJECT_B, WORKSPACE_B, 'B', 'b'],
  );
}, 120_000);

afterAll(async () => {
  if (client) await client.close();
});

async function insertDashboard(
  workspaceId: string,
  projectId: string | null,
  slug: string,
): Promise<void> {
  await client.query(
    `INSERT INTO dashboards (workspace_id, project_id, name, slug, config)
     VALUES ($1, $2, $3, $4, '{"widgets":[]}'::jsonb)`,
    [workspaceId, projectId, slug, slug],
  );
}

describe('dashboards tenancy', () => {
  it("keeps one workspace's dashboards invisible to another", async () => {
    await insertDashboard(WORKSPACE_A, PROJECT_A, 'release');
    await insertDashboard(WORKSPACE_B, PROJECT_B, 'release');

    const inA = await client.query<{ slug: string }>(
      `SELECT slug FROM dashboards WHERE workspace_id = $1`,
      [WORKSPACE_A],
    );
    const inB = await client.query<{ slug: string }>(
      `SELECT slug FROM dashboards WHERE workspace_id = $1`,
      [WORKSPACE_B],
    );
    expect(inA.rows).toEqual([{ slug: 'release' }]);
    expect(inB.rows).toEqual([{ slug: 'release' }]);
  });

  it('refuses a second dashboard with the same slug in one workspace', async () => {
    await expect(insertDashboard(WORKSPACE_A, PROJECT_A, 'release')).rejects.toThrow();
  });

  it('allows the same slug in another workspace', async () => {
    await expect(insertDashboard(WORKSPACE_B, null, 'release-2')).resolves.toBeUndefined();
  });

  it('refuses a dashboard for a workspace that does not exist', async () => {
    await expect(insertDashboard('ws-dashboards-unregistered', null, 'orphan')).rejects.toThrow();
  });

  it('deletes a project dashboard when its project is deleted', async () => {
    await insertDashboard(WORKSPACE_A, PROJECT_A, 'project-only');
    await client.query(`DELETE FROM projects WHERE id = $1`, [PROJECT_A]);
    const rows = await client.query(`SELECT id FROM dashboards WHERE project_id = $1`, [PROJECT_A]);
    expect(rows.rows).toEqual([]);
  });
});
