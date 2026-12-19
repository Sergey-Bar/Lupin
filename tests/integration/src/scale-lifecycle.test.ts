import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';

import { createMigratedDatabase } from './migrations.js';

const WORKSPACE_A = 'ws-scale-a';
const WORKSPACE_B = 'ws-scale-b';
let client: PGlite;

beforeAll(async () => {
  client = await createMigratedDatabase();
  await client.query(
    `INSERT INTO workspaces (id, name, config_path, created_at)
     VALUES ($1, $2, $3, now()), ($4, $5, $6, now())`,
    [WORKSPACE_A, 'Scale A', '/a', WORKSPACE_B, 'Scale B', '/b'],
  );
}, 120_000);

afterAll(async () => {
  if (client) await client.close();
});

describe('scale lifecycle schema', () => {
  it('creates partitioned archival tables for runs, tests, events, audit and artifacts', async () => {
    const result = await client.query<{ relname: string; relkind: string }>(
      `SELECT relname, relkind FROM pg_class
       WHERE relname IN ('runs_archive', 'tests_archive', 'run_events_archive', 'audit_events_archive', 'artifacts_archive')
       ORDER BY relname`,
    );
    expect(result.rows).toEqual([
      { relname: 'artifacts_archive', relkind: 'p' },
      { relname: 'audit_events_archive', relkind: 'p' },
      { relname: 'run_events_archive', relkind: 'p' },
      { relname: 'runs_archive', relkind: 'p' },
      { relname: 'tests_archive', relkind: 'p' },
    ]);
  });

  it('writes an archive row through its default partition and keeps the tenant boundary', async () => {
    const id = '00000000-0000-4000-8000-0000000000a1';
    await client.query(
      `INSERT INTO runs_archive (id, workspace_id, created_at, payload)
       VALUES ($1, $2, now(), '{}'::jsonb)`,
      [id, WORKSPACE_A],
    );
    const inA = await client.query<{ id: string }>(
      `SELECT id FROM runs_archive WHERE workspace_id = $1`,
      [WORKSPACE_A],
    );
    const inB = await client.query<{ id: string }>(
      `SELECT id FROM runs_archive WHERE workspace_id = $1`,
      [WORKSPACE_B],
    );
    expect(inA.rows.map((row) => row.id)).toContain(id);
    expect(inB.rows).toEqual([]);
  });

  it('parks an exhausted queue job in dead_letter_jobs with a workspace', async () => {
    const id = '00000000-0000-4000-8000-0000000000b1';
    await client.query(
      `INSERT INTO dead_letter_jobs (id, workspace_id, job_id, run_id, attempt, reason)
       VALUES ($1, $2, $3, $4, 3, 'max-attempts')`,
      [id, WORKSPACE_A, id, id],
    );
    const row = await client.query<{ attempt: number; reason: string }>(
      `SELECT attempt, reason FROM dead_letter_jobs WHERE id = $1`,
      [id],
    );
    expect(row.rows[0]).toEqual({ attempt: 3, reason: 'max-attempts' });
    await expect(
      client.query(
        `INSERT INTO dead_letter_jobs (workspace_id, job_id, run_id, attempt, reason)
         VALUES ($1, gen_random_uuid(), gen_random_uuid(), 0, 'bad')`,
        [WORKSPACE_A],
      ),
    ).rejects.toThrow();
  });
});
