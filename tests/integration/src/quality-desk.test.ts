import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';

import { createMigratedDatabase } from './migrations.js';

/**
 * The Quality Desk tables against the real migration graph.
 *
 * `0070_quality_desk` collapses six logical migrations into one additive file. This
 * suite proves the invariants the schema asserts, through PostgreSQL rather than the
 * Drizzle types: every row is fenced to its workspace, an unregistered workspace is
 * refused by the key, a soft-deleted case keeps its history, a manual result cascades
 * with its run, and the database rejects a status outside the declared vocabulary.
 */

const WORKSPACE_A = 'ws-quality-desk-a';
const WORKSPACE_B = 'ws-quality-desk-b';

let client: PGlite;

beforeAll(async () => {
  client = await createMigratedDatabase();
  await client.query(
    `INSERT INTO workspaces (id, name, config_path, created_at)
     VALUES ($1, $2, $3, now()), ($4, $5, $6, now())`,
    [WORKSPACE_A, 'Quality Desk A', '/a', WORKSPACE_B, 'Quality Desk B', '/b'],
  );
}, 120_000);

afterAll(async () => {
  if (client) await client.close();
});

describe('quality desk tenancy', () => {
  it('refuses a suite that names a workspace that does not exist', async () => {
    await expect(
      client.query(
        `INSERT INTO test_suites (id, workspace_id, name) VALUES (gen_random_uuid(), $1, $2)`,
        ['ws-quality-desk-unregistered', 'Orphan suite'],
      ),
    ).rejects.toThrow();
  });

  it("keeps one workspace's suites invisible to another", async () => {
    await client.query(
      `INSERT INTO test_suites (id, workspace_id, name) VALUES (gen_random_uuid(), $1, $2)`,
      [WORKSPACE_A, 'Checkout'],
    );

    const inA = await client.query<{ name: string }>(
      `SELECT name FROM test_suites WHERE workspace_id = $1`,
      [WORKSPACE_A],
    );
    const inB = await client.query<{ name: string }>(
      `SELECT name FROM test_suites WHERE workspace_id = $1`,
      [WORKSPACE_B],
    );

    expect(inA.rows.map((row) => row.name)).toContain('Checkout');
    expect(inB.rows).toEqual([]);
  });
});

describe('quality desk lifecycle', () => {
  it('keeps a case history when the case is soft-deleted', async () => {
    const caseId = '00000000-0000-4000-8000-0000000000c1';
    await client.query(`INSERT INTO test_cases (id, workspace_id, title) VALUES ($1, $2, $3)`, [
      caseId,
      WORKSPACE_A,
      'Login works',
    ]);
    await client.query(
      `INSERT INTO test_case_history (id, workspace_id, case_id, version, snapshot)
       VALUES (gen_random_uuid(), $1, $2, $3, $4::jsonb)`,
      [WORKSPACE_A, caseId, 1, JSON.stringify({ title: 'Login works' })],
    );

    await client.query(`UPDATE test_cases SET deleted_at = now() WHERE id = $1`, [caseId]);

    const history = await client.query<{ version: number }>(
      `SELECT version FROM test_case_history WHERE case_id = $1`,
      [caseId],
    );
    expect(history.rows).toHaveLength(1);

    const live = await client.query<{ id: string }>(
      `SELECT id FROM test_cases WHERE workspace_id = $1 AND deleted_at IS NULL`,
      [WORKSPACE_A],
    );
    expect(live.rows.map((row) => row.id)).not.toContain(caseId);
  });

  it('removes manual results with their run', async () => {
    const caseId = '00000000-0000-4000-8000-0000000000c2';
    const runId = '00000000-0000-4000-8000-0000000000d1';
    const resultId = '00000000-0000-4000-8000-0000000000e1';

    await client.query(`INSERT INTO test_cases (id, workspace_id, title) VALUES ($1, $2, $3)`, [
      caseId,
      WORKSPACE_A,
      'Cascade case',
    ]);
    await client.query(`INSERT INTO manual_runs (id, workspace_id, name) VALUES ($1, $2, $3)`, [
      runId,
      WORKSPACE_A,
      'Smoke pass',
    ]);
    await client.query(
      `INSERT INTO manual_results (id, workspace_id, run_id, case_id, status)
       VALUES ($1, $2, $3, $4, $5)`,
      [resultId, WORKSPACE_A, runId, caseId, 'passed'],
    );

    await client.query(`DELETE FROM manual_runs WHERE id = $1`, [runId]);

    const results = await client.query<{ id: string }>(
      `SELECT id FROM manual_results WHERE id = $1`,
      [resultId],
    );
    expect(results.rows).toEqual([]);
  });

  it('refuses an out-of-vocabulary status', async () => {
    await expect(
      client.query(
        `INSERT INTO test_cases (id, workspace_id, title, status)
         VALUES (gen_random_uuid(), $1, $2, $3)`,
        [WORKSPACE_A, 'Bad status', 'invented'],
      ),
    ).rejects.toThrow();
  });

  it('keeps workflow states, comments and approvals fenced to their workspace', async () => {
    const caseId = '00000000-0000-4000-8000-0000000000c3';
    await client.query(
      `INSERT INTO test_case_workflow_states (id, workspace_id, name, label)
       VALUES (gen_random_uuid(), $1, $2, $3)`,
      [WORKSPACE_A, 'in-review', 'In review'],
    );
    await client.query(
      `INSERT INTO test_cases (id, workspace_id, title, custom_fields, workflow_state)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [
        caseId,
        WORKSPACE_A,
        'Collaborative case',
        JSON.stringify({ component: 'checkout' }),
        'in-review',
      ],
    );
    await client.query(
      `INSERT INTO case_comments (id, workspace_id, case_id, author, body)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [WORKSPACE_A, caseId, 'user:operator', 'Please review'],
    );
    await client.query(
      `INSERT INTO case_approvals (id, workspace_id, case_id, requested_by)
       VALUES (gen_random_uuid(), $1, $2, $3)`,
      [WORKSPACE_A, caseId, 'user:operator'],
    );

    const statesInB = await client.query<{ name: string }>(
      `SELECT name FROM test_case_workflow_states WHERE workspace_id = $1`,
      [WORKSPACE_B],
    );
    const commentsInB = await client.query<{ body: string }>(
      `SELECT body FROM case_comments WHERE workspace_id = $1`,
      [WORKSPACE_B],
    );
    const approvalsInB = await client.query<{ status: string }>(
      `SELECT status FROM case_approvals WHERE workspace_id = $1`,
      [WORKSPACE_B],
    );
    expect(statesInB.rows).toEqual([]);
    expect(commentsInB.rows).toEqual([]);
    expect(approvalsInB.rows).toEqual([]);

    await client.query(`DELETE FROM test_cases WHERE id = $1`, [caseId]);
    const comments = await client.query<{ id: string }>(
      `SELECT id FROM case_comments WHERE case_id = $1`,
      [caseId],
    );
    const approvals = await client.query<{ id: string }>(
      `SELECT id FROM case_approvals WHERE case_id = $1`,
      [caseId],
    );
    expect(comments.rows).toEqual([]);
    expect(approvals.rows).toEqual([]);
  });
});
