import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import * as schema from '@lupin/db';
import { BranchVerdictPortfolioSchema, BranchVerdictSchema } from '@lupin/shared-contracts';
import { createErrorBoundary } from '../errors/boundary.js';
import { createBranchVerdictRoutes } from '../routes/branch-verdict.js';
import {
  BRANCH_VERDICT_RETENTION,
  pruneSnapshots,
  readBranchVerdict,
  readBranchVerdictPortfolio,
  readBranchVerdictPolicy,
  recordBranchVerdict,
  validateChangedPath,
  type BranchVerdictDeps,
} from './branch-verdict-service.js';

/**
 * The branch verdict against the real migration graph.
 *
 * The row is the snapshot a CI job sent; the answer is derived from the stubs below — a
 * passing gate, a coverage map and a finished run — so every claim is about the service's
 * rules and the tenancy boundary, not about a mocked repository.
 */
const DRIZZLE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  path.resolve(process.cwd(), '../../packages/db/drizzle'),
);

function migrationSql(): string {
  const journal = JSON.parse(readFileSync(path.join(DRIZZLE, 'meta', '_journal.json'), 'utf8')) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  return journal.entries
    .slice()
    .sort((left, right) => left.idx - right.idx)
    .map((entry) =>
      readFileSync(path.join(DRIZZLE, `${entry.tag}.sql`), 'utf8')
        .split('--> statement-breakpoint')
        .map((statement) => statement.trim())
        .filter(Boolean)
        .join(';\n'),
    )
    .join(';\n');
}

async function migrated() {
  const client = new PGlite();
  await client.exec(migrationSql());
  return { client, db: drizzle(client, { schema }) };
}

type Db = ReturnType<typeof drizzle<typeof schema>>;

interface ProjectRowLike {
  id: string;
  name: string;
  slug: string;
  repoPath: string | null;
  repositoryUrl: string | null;
  defaultBranch: string | null;
  profile: Record<string, unknown>;
  settings: Record<string, unknown>;
}

async function seed(
  db: Db,
  workspaceId = 'ws-1',
  health: Record<string, unknown> | null = { branchVerdict: { enabled: true } },
  slug = 'app',
): Promise<string> {
  await db
    .insert(schema.workspaces)
    .values({ id: workspaceId, name: 'Workspace', configPath: '/config', createdAt: new Date() })
    .onConflictDoNothing();
  const [project] = await db
    .insert(schema.projects)
    .values({
      workspaceId,
      name: `app-${workspaceId}`,
      slug: `${slug}-${workspaceId}`,
      repoPath: '/repos/app',
      profile: health === null ? {} : { health },
    })
    .returning({ id: schema.projects.id });
  return project?.id ?? '';
}

function deps(
  db: Db,
  workspaceId = 'ws-1',
  over: Partial<BranchVerdictDeps> = {},
): BranchVerdictDeps & { listProjects: () => Promise<ProjectRowLike[]> } {
  return {
    db: db as never,
    workspaceId,
    now: () => new Date('2026-11-29T12:00:00.000Z'),
    gateFor: async () => ({ verdict: 'passed', reasons: [] }),
    coverageFor: async () => ({
      files: [{ path: 'src/a.ts', executable: [1, 2], covered: [1, 2] }],
    }),
    testsFor: async () => ({ runIds: ['run-1'], total: 4, failed: 0, flaky: 0, unfinished: 0 }),
    trackedFilesFor: async () => ['src/a.ts', 'src/a.test.ts'],
    flakyLimitFor: async () => 5,
    projectNameFor: async () => 'app',
    listProjects: async () => [],
    ...over,
  };
}

/** The same deps with a portfolio lister, for the aggregate tests. */
function withProjects(
  db: Db,
  workspaceId = 'ws-1',
): BranchVerdictDeps & { listProjects: () => Promise<ProjectRowLike[]> } {
  return {
    ...deps(db, workspaceId),
    listProjects: async () =>
      (await db.select().from(schema.projects)) as unknown as ProjectRowLike[],
  };
}
function mounted(routes: Hono): Hono {
  const { onError } = createErrorBoundary({
    log: () => undefined,
    reportError: () => undefined,
    requestId: () => 'NO_REQUEST',
  });
  return new Hono().onError(onError).route('/', routes);
}

const CHANGE = [{ path: 'src/a.ts', status: 'modified' as const, addedLines: [1, 2] }];
const SHA = 'a'.repeat(40);

describe('recordBranchVerdict', () => {
  it('stores the snapshot, evaluates it, and reads it back', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db);
      const depsFor = deps(db);
      const created = await recordBranchVerdict(depsFor, projectId, {
        branch: 'feature',
        commit: SHA,
        base: 'main',
        changedFiles: CHANGE,
      });
      expect(BranchVerdictSchema.parse(created).verdict).toBe('passed');
      expect(created.impact.files[0]?.state).toBe('covered');
      expect(created.policy.enabled).toBe(true);
      expect(created.github.checkRun?.name).toBe('Lupin: app');

      const read = await readBranchVerdict(depsFor, projectId, { branch: 'feature', commit: SHA });
      expect(read.verdict).toBe('passed');
      expect(read.base).toBe('main');
      expect(read.evidence.pagePath).toContain('/dashboard/branches/feature');

      const rows = await db.select().from(schema.branchVerdictInputs);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.source).toBe('cli');
    } finally {
      await client.close();
    }
  });

  it('is not_configured, with the enabling sentence, when no policy is checked in', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db, 'ws-1', null);
      const answer = await recordBranchVerdict(deps(db), projectId, {
        branch: 'feature',
        commit: SHA,
        changedFiles: CHANGE,
      });
      expect(answer.verdict).toBe('not_configured');
      expect(answer.policy.source).toBe('installation-default');
      expect(answer.reasons[0]).toMatch(/health\.branchVerdict\.enabled/u);
    } finally {
      await client.close();
    }
  });

  it('names an invalid policy block by field instead of crashing', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db, 'ws-1', {
        branchVerdict: { enabled: 'yes' },
      });
      const project = {
        profile: { health: { branchVerdict: { enabled: 'yes' } } },
      };
      expect(readBranchVerdictPolicy(project as never).problem).toMatch(
        /health\.branchVerdict\.enabled/u,
      );
      const answer = await recordBranchVerdict(deps(db), projectId, {
        branch: 'feature',
        commit: SHA,
        changedFiles: CHANGE,
      });
      expect(answer.verdict).toBe('not_configured');
      expect(answer.reasons[0]).toMatch(/invalid/u);
    } finally {
      await client.close();
    }
  });

  it('is unknown when the commit has no coverage and no run', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db);
      const answer = await recordBranchVerdict(
        deps(db, 'ws-1', {
          coverageFor: async () => null,
          testsFor: async () => ({ runIds: [], total: 0, failed: 0, flaky: 0, unfinished: 0 }),
        }),
        projectId,
        { branch: 'feature', commit: SHA, changedFiles: CHANGE },
      );
      expect(answer.verdict).toBe('unknown');
      expect(answer.impact.files[0]?.state).toBe('unknown');
      expect(answer.reasons.join(' ')).toMatch(/No test run is recorded/u);
    } finally {
      await client.close();
    }
  });

  it('refuses a request that does not parse, before touching the snapshot', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db);
      await expect(
        recordBranchVerdict(deps(db), projectId, { commit: SHA, changedFiles: [] }),
      ).rejects.toMatchObject({ code: 'INVALID_REQUEST_BODY' });
      expect(await db.select().from(schema.branchVerdictInputs)).toHaveLength(0);
    } finally {
      await client.close();
    }
  });

  it('refuses an empty, NUL or root-escaping path with the lexical checks', () => {
    expect(() => validateChangedPath(null, '')).toThrow(/empty/u);
    expect(() => validateChangedPath(null, 'src/\u0000a.ts')).toThrow(/NUL/u);
    expect(() => validateChangedPath(null, 'a/../../x.ts')).toThrow(/segment/u);
  });

  it('puts the application origin in front of the page path', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db);
      const answer = await recordBranchVerdict(
        deps(db, 'ws-1', { pageBaseUrl: 'https://app.test/' }),
        projectId,
        { branch: 'feature', commit: SHA, changedFiles: CHANGE },
      );
      expect(answer.github.checkRun?.detailsUrl).toBe(
        `https://app.test/dashboard/branches/feature?commit=${SHA}`,
      );
    } finally {
      await client.close();
    }
  });
  it('refuses an absolute path and a traversal before writing anything', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db);
      for (const bad of ['/etc/passwd', '../secrets.ts', 'src/../../x.ts', 'C:\\Windows\\x']) {
        await expect(
          recordBranchVerdict(deps(db), projectId, {
            branch: 'feature',
            commit: SHA,
            changedFiles: [{ path: bad, status: 'modified' }],
          }),
        ).rejects.toMatchObject({ code: 'INVALID_REQUEST_BODY' });
      }
      expect(await db.select().from(schema.branchVerdictInputs)).toHaveLength(0);
      expect(() => validateChangedPath('/repos/app', 'src/../../x.ts')).toThrow();
    } finally {
      await client.close();
    }
  });

  it('does not read or write another workspace’s project', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db, 'ws-1');
      const other = deps(db, 'ws-2');
      await expect(
        readBranchVerdict(other, projectId, { branch: 'feature', commit: SHA }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await db.insert(schema.workspaces).values({
        id: 'ws-2',
        name: 'Other',
        configPath: '/other',
        createdAt: new Date(),
      });
      await expect(
        recordBranchVerdict(other, projectId, {
          branch: 'feature',
          commit: SHA,
          changedFiles: CHANGE,
        }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    } finally {
      await client.close();
    }
  });

  it('keeps only the newest snapshots per project', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db);
      const values = Array.from({ length: BRANCH_VERDICT_RETENTION + 5 }, (_, index) => ({
        workspaceId: 'ws-1',
        projectId,
        branch: 'feature',
        commit: `${String(index).padStart(40, '0')}`,
        base: null,
        changedFiles: [],
        source: 'cli' as const,
        createdAt: new Date(2026, 0, 1, 0, 0, index),
        updatedAt: new Date(2026, 0, 1, 0, 0, index),
      }));
      await db.insert(schema.branchVerdictInputs).values(values);
      await pruneSnapshots(deps(db), projectId);
      const rows = await db.select().from(schema.branchVerdictInputs);
      expect(rows).toHaveLength(BRANCH_VERDICT_RETENTION);
      expect(rows.some((row) => row.commit === `${String(0).padStart(40, '0')}`)).toBe(false);
    } finally {
      await client.close();
    }
  });
});

describe('readBranchVerdict', () => {
  it('says no snapshot is stored rather than inventing a verdict', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db);
      const answer = await readBranchVerdict(deps(db), projectId, {
        branch: 'feature',
        commit: SHA,
      });
      expect(answer.verdict).toBe('not_configured');
      expect(answer.reasons[0]).toMatch(/No branch-verdict input is stored/u);
    } finally {
      await client.close();
    }
  });
});

describe('readBranchVerdictPortfolio', () => {
  it('includes only enabled projects and aggregates their answers', async () => {
    const { client, db } = await migrated();
    try {
      const first = await seed(db, 'ws-1', { branchVerdict: { enabled: true } });
      const second = await seed(db, 'ws-1', { branchVerdict: { enabled: false } }, 'second');
      const depsFor = withProjects(db);
      await recordBranchVerdict(depsFor, first, {
        branch: 'feature',
        commit: SHA,
        changedFiles: CHANGE,
      });
      await recordBranchVerdict(depsFor, second, {
        branch: 'feature',
        commit: SHA,
        changedFiles: CHANGE,
      });
      const portfolio = await readBranchVerdictPortfolio(depsFor, {
        branch: 'feature',
        commit: SHA,
      });
      expect(BranchVerdictPortfolioSchema.parse(portfolio).projects).toHaveLength(1);
      expect(portfolio.verdict).toBe('passed');
      expect(portfolio.projects[0]?.projectId).toBe(first);

      const otherCheckout = await readBranchVerdictPortfolio(depsFor, {
        branch: 'feature',
        commit: SHA,
        repoPath: '/repos/not-this-one',
      });
      expect(otherCheckout.projects).toHaveLength(0);
      expect(otherCheckout.verdict).toBe('not_configured');

      const thisCheckout = await readBranchVerdictPortfolio(depsFor, {
        branch: 'feature',
        commit: SHA,
        repoPath: '/repos/app',
      });
      expect(thisCheckout.projects).toHaveLength(1);
    } finally {
      await client.close();
    }
  });
});

describe('the branch-verdict routes', () => {
  it('answers 400 for a traversal and 200 for a valid write and read', async () => {
    const { client, db } = await migrated();
    try {
      const projectId = await seed(db);
      const app = mounted(
        createBranchVerdictRoutes({
          deps: withProjects(db),
          access: {
            mode: 'open',
            authenticateToken: async () => null,
            hasSession: async () => false,
          },
        }),
      );
      const bad = await app.request(`/api/v1/projects/${projectId}/branch-verdict`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          branch: 'feature',
          commit: SHA,
          changedFiles: [{ path: '../escape.ts', status: 'modified' }],
        }),
      });
      expect(bad.status).toBe(400);

      const invalidJson = await app.request(`/api/v1/projects/${projectId}/branch-verdict`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'not json',
      });
      expect(invalidJson.status).toBe(400);

      const missingBranch = await app.request(`/api/v1/projects/${projectId}/branch-verdict`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ commit: SHA, changedFiles: [] }),
      });
      expect(missingBranch.status).toBe(400);

      const noQuery = await app.request(`/api/v1/projects/${projectId}/branch-verdict`);
      expect(noQuery.status).toBe(400);
      const noAggregateQuery = await app.request('/api/v1/branch-verdict');
      expect(noAggregateQuery.status).toBe(400);

      const good = await app.request(`/api/v1/projects/${projectId}/branch-verdict`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ branch: 'feature', commit: SHA, changedFiles: CHANGE }),
      });
      expect(good.status).toBe(200);
      const answer = BranchVerdictSchema.parse(await good.json());
      expect(answer.verdict).toBe('passed');

      const read = await app.request(
        `/api/v1/projects/${projectId}/branch-verdict?branch=feature&commit=${SHA}`,
      );
      expect(read.status).toBe(200);
      expect(BranchVerdictSchema.parse(await read.json()).verdict).toBe('passed');

      // The monorepo aggregate, and its evidence row in the authorization matrix.
      const portfolio = await app.request(`/api/v1/branch-verdict?branch=feature&commit=${SHA}`);
      expect(portfolio.status).toBe(200);
      const aggregate = BranchVerdictPortfolioSchema.parse(await portfolio.json());
      expect(aggregate.verdict).toBe('passed');
      expect(aggregate.projects).toHaveLength(1);
    } finally {
      await client.close();
    }
  });
});
