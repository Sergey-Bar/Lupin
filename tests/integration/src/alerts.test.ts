import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';

import { createMigratedDatabase } from './migrations.js';

/** `alert_rules` and `alert_events` against the real graph (W6): tenant, dedup, cascade. */
const WORKSPACE_A = 'ws-alerts-a';
const WORKSPACE_B = 'ws-alerts-b';
const PROJECT_A = '00000000-0000-4000-8000-0000000000a1';
const PROJECT_B = '00000000-0000-4000-8000-0000000000b1';

let client: PGlite;

beforeAll(async () => {
  client = await createMigratedDatabase();
  await client.query(
    `INSERT INTO workspaces (id, name, config_path, created_at)
     VALUES ($1, $2, $3, now()), ($4, $5, $6, now())`,
    [WORKSPACE_A, 'Alerts A', '/a', WORKSPACE_B, 'Alerts B', '/b'],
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

async function insertRule(workspaceId: string, projectId: string, name: string): Promise<string> {
  const rows = await client.query<{ id: string }>(
    `INSERT INTO alert_rules (workspace_id, project_id, name, comparator, threshold)
     VALUES ($1, $2, $3, 'above', 50) RETURNING id`,
    [workspaceId, projectId, name],
  );
  return rows.rows[0]?.id ?? '';
}

describe('alert rules tenancy', () => {
  it("keeps one workspace's rules invisible to another", async () => {
    const ruleA = await insertRule(WORKSPACE_A, PROJECT_A, 'release');
    await insertRule(WORKSPACE_B, PROJECT_B, 'release');

    const inA = await client.query<{ name: string }>(
      `SELECT name FROM alert_rules WHERE workspace_id = $1`,
      [WORKSPACE_A],
    );
    expect(inA.rows).toEqual([{ name: 'release' }]);

    await client.query(
      `INSERT INTO alert_events (workspace_id, rule_id, project_id, value, dedup_key)
       VALUES ($1, $2, $3, 60, $4)`,
      [WORKSPACE_A, ruleA, PROJECT_A, `${ruleA}:2026-12-14`],
    );
    await expect(
      client.query(
        `INSERT INTO alert_events (workspace_id, rule_id, project_id, value, dedup_key)
         VALUES ($1, $2, $3, 61, $4)`,
        [WORKSPACE_A, ruleA, PROJECT_A, `${ruleA}:2026-12-14`],
      ),
    ).rejects.toThrow();
  });

  it('deletes events when their project is deleted', async () => {
    const [event] = (
      await client.query<{ id: string }>(
        `SELECT id FROM alert_events WHERE workspace_id = $1 LIMIT 1`,
        [WORKSPACE_A],
      )
    ).rows;
    await client.query(`DELETE FROM projects WHERE id = $1`, [PROJECT_A]);
    const rows = await client.query(`SELECT id FROM alert_events WHERE id = $1`, [event?.id]);
    expect(rows.rows).toEqual([]);
  });
});
