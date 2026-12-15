import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';

import { createMigratedDatabase } from './migrations.js';

/**
 * `smart_tag_rules` against the real migration graph (W3).
 *
 * A rule row is an override for one workspace and one tag. The test proves the tenant is the
 * boundary — one workspace's disabled rule is invisible to the other — and that the unique
 * key makes an update one row rather than a second rule.
 */
const WORKSPACE_A = 'ws-smart-tags-a';
const WORKSPACE_B = 'ws-smart-tags-b';

let client: PGlite;

beforeAll(async () => {
  client = await createMigratedDatabase();
  await client.query(
    `INSERT INTO workspaces (id, name, config_path, created_at)
     VALUES ($1, $2, $3, now()), ($4, $5, $6, now())`,
    [WORKSPACE_A, 'Smart Tags A', '/a', WORKSPACE_B, 'Smart Tags B', '/b'],
  );
}, 120_000);

afterAll(async () => {
  if (client) await client.close();
});

async function upsert(
  workspaceId: string,
  tag: string,
  enabled: boolean,
  thresholds: Record<string, number>,
): Promise<void> {
  await client.query(
    `INSERT INTO smart_tag_rules (workspace_id, tag, enabled, thresholds)
     VALUES ($1, $2, $3, $4::jsonb)
     ON CONFLICT (workspace_id, tag)
     DO UPDATE SET enabled = EXCLUDED.enabled, thresholds = EXCLUDED.thresholds, updated_at = now()`,
    [workspaceId, tag, enabled, JSON.stringify(thresholds)],
  );
}

describe('smart tag rules tenancy', () => {
  it("keeps one workspace's rule overrides invisible to another", async () => {
    await upsert(WORKSPACE_A, 'flaky', false, {});
    await upsert(WORKSPACE_B, 'flaky', true, { minFlips: 2 });

    const inA = await client.query<{ enabled: boolean }>(
      `SELECT enabled FROM smart_tag_rules WHERE workspace_id = $1`,
      [WORKSPACE_A],
    );
    const inB = await client.query<{ enabled: boolean; thresholds: unknown }>(
      `SELECT enabled, thresholds FROM smart_tag_rules WHERE workspace_id = $1`,
      [WORKSPACE_B],
    );
    expect(inA.rows).toEqual([{ enabled: false }]);
    expect(inB.rows[0]?.enabled).toBe(true);
    expect(inB.rows[0]?.thresholds).toEqual({ minFlips: 2 });
  });

  it('updates one row when the same tag is configured again', async () => {
    await upsert(WORKSPACE_A, 'flaky', true, { minFlips: 3 });
    const rows = await client.query<{ enabled: boolean; thresholds: unknown }>(
      `SELECT enabled, thresholds FROM smart_tag_rules WHERE workspace_id = $1 AND tag = 'flaky'`,
      [WORKSPACE_A],
    );
    expect(rows.rows).toEqual([{ enabled: true, thresholds: { minFlips: 3 } }]);
  });

  it('refuses a rule for a workspace that does not exist', async () => {
    await expect(upsert('ws-smart-tags-unregistered', 'slow', true, {})).rejects.toThrow();
  });
});
