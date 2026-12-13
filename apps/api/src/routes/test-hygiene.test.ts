import { afterEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import * as schema from '@lupin/db';
import { TestHygieneScanResultSchema } from '@lupin/shared-contracts';
import { createErrorBoundary } from '../errors/boundary.js';
import type { CallerResolver } from '../http/roles.js';
import type { Caller } from '../services/access-service.js';
import { migratedDatabase } from '../test-support/migrated-database.js';
import { syntheticReporterSecret } from '../test-support/synthetic-credentials.js';
import { agentProject } from '../test-support/agent-fixtures.js';
import { createRepoHealthRoutes } from './repo-health.js';
import { TEST_HYGIENE_MAX_BYTES } from './test-hygiene.js';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const SECRET = syntheticReporterSecret();
const NOW = new Date('2026-12-11T00:00:00.000Z');

// POST /api/v1/projects/:id/health/test-hygiene

async function harness() {
  const { db, close } = await migratedDatabase();
  closers.push(close);
  const projectId = await agentProject(db);
  const tokens: Record<string, Caller> = {
    lup_viewer: { actor: 'token:viewer', role: 'viewer', uploaderFor: null },
    lup_uploader: { actor: 'token:uploader', role: 'viewer', uploaderFor: projectId },
  };
  const access: CallerResolver = {
    mode: 'enforced',
    authenticateToken: async (token) => tokens[token] ?? null,
    hasSession: async () => false,
  };
  const { onError } = createErrorBoundary({
    log: () => undefined,
    reportError: () => undefined,
    requestId: () => 'NO_REQUEST',
  });
  const base = { db: db as never, workspaceId: 'ws-1', now: () => NOW };
  const app = new Hono().onError(onError).route(
    '/',
    createRepoHealthRoutes({
      ...base,
      access,
      reporterSecret: SECRET,
      requireReporterSecret: true,
    }),
  );
  const call = (body: unknown, options: { token?: string; query?: string } = {}) =>
    app.request(`/api/v1/projects/${projectId}/health/test-hygiene${options.query ?? ''}`, {
      method: 'POST',
      headers: {
        ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
        'content-type': 'application/json',
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { db, projectId, call };
}

const focused = "it.only('runs alone', () => {});";

describe('POST /health/test-hygiene', () => {
  it('takes the files from CI and answers with the scan result, audited with counts only', async () => {
    const { call, db } = await harness();
    const response = await call(
      { branch: 'main', files: [{ path: 'tests/a.test.ts', text: focused }] },
      { token: SECRET },
    );
    expect(response.status).toBe(201);
    const result = TestHygieneScanResultSchema.parse(await response.json());
    expect(result).toMatchObject({
      branch: 'main',
      filesScanned: 1,
      ignored: 0,
      truncated: false,
      heuristics: false,
    });
    expect(result.findings.new).toBe(1);
    const [row] = await db.select().from(schema.auditEvents);
    expect(row).toMatchObject({
      action: 'health.test-hygiene.upload',
      details: {
        branch: 'main',
        files: 1,
        ignored: 0,
        truncated: false,
        heuristics: false,
        findings: { new: 1, persisting: 0, fixed: 0 },
      },
    });
    expect(JSON.stringify(row)).not.toContain(focused);
  });

  it('turns the heuristic rules on with ?heuristics=true', async () => {
    const { call } = await harness();
    const response = await call(
      { branch: 'main', files: [{ path: 'tests/a.test.ts', text: "it('x', () => { run(); });" }] },
      { token: SECRET, query: '?heuristics=true' },
    );
    expect(response.status).toBe(201);
    const result = TestHygieneScanResultSchema.parse(await response.json());
    expect(result.heuristics).toBe(true);
    expect(result.findings.new).toBe(1);
  });

  it('accepts a project-pinned uploader token', async () => {
    const { call } = await harness();
    const response = await call(
      { branch: 'main', files: [{ path: 'tests/a.test.ts', text: focused }] },
      { token: 'lup_uploader' },
    );
    expect(response.status).toBe(201);
  });

  it('refuses a viewer token, a missing credential and a malformed body', async () => {
    const { call, db } = await harness();
    expect(
      (
        await call(
          { branch: 'main', files: [{ path: 'tests/a.test.ts', text: focused }] },
          { token: 'lup_viewer' },
        )
      ).status,
    ).toBe(403);
    expect((await call({ branch: 'main', files: [] })).status).toBe(401);
    expect((await call('{', { token: SECRET })).status).toBe(400);
    expect(
      (
        await call(
          { files: [{ path: 'tests/a.test.ts', text: focused }] },
          { token: SECRET, query: '?heuristics=maybe' },
        )
      ).status,
    ).toBe(400);
    expect(await db.select().from(schema.healthFindings)).toEqual([]);
  });

  it('refuses a body larger than the upload limit', async () => {
    const { call } = await harness();
    const response = await call(
      {
        branch: 'main',
        files: [{ path: 'tests/a.test.ts', text: 'x'.repeat(TEST_HYGIENE_MAX_BYTES + 1) }],
      },
      { token: SECRET },
    );
    expect(response.status).toBe(413);
  });
});
