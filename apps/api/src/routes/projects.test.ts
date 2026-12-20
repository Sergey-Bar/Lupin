import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { Hono } from 'hono';
import * as schema from '@lupin/db';
import { createErrorBoundary } from '../errors/boundary.js';
import { createProjectsRoutes } from './projects.js';
import { InMemoryExecutionStore } from '../execution/in-memory-execution-store.js';
import { defaultPolicy } from '../execution/quality-gate.js';
import type { ExecutionRun } from '../execution/types.js';
import { readHistory } from '../services/scan-history-service.js';
import { literalView } from '@lupin/projects';
import type { RepositoryView } from '@lupin/projects';
import {
  CopilotAnswerSchema,
  ProjectHistorySchema,
  QaScoreSchema,
  QualityIndexSchema,
  QualityPortfolioSchema,
  QualityPulseSchema,
  ReleaseReadinessCardSchema,
  RepoScanSchema,
  ScoreDeltaSchema,
  SmartTaggedTestsSchema,
  SmartTagRulesSchema,
  TestPerformanceResponseSchema,
  ApiQualitySchema,
  AccessibilityReportSchema,
  AccessibilitySummarySchema,
} from '@lupin/shared-contracts';

/**
 * The registry and the score, over a real migrated database.
 *
 * PGlite rather than a mock: the claims under test are about **foreign keys** and
 * **columns that must exist** (`runs.project_id` resolving to a registry row,
 * `projects.profile` carrying a detector version), and a mocked repository cannot
 * assert either. Migration 0023's pre-audit also raises rather than repairs, which
 * is only observable against a real graph.
 */

const NODE_REPO: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({
    name: 'svc',
    scripts: { test: 'vitest run', 'test:e2e': 'playwright test' },
    devDependencies: { vitest: '^4.1.5', '@playwright/test': '^1.63.0' },
  }),
  'pnpm-lock.yaml': 'lockfileVersion: 9.0\n',
};

/**
 * The migration graph read straight from the journal, exactly as
 * `routes/execution.test.ts` does it.
 *
 * Copied rather than imported: that helper lives in `tests/integration`, which is a
 * different package with its own dependency graph, and making `apps/api` a
 * workspace devDependency of the integration suite so it could borrow four lines
 * would be a dependency in the wrong direction. The graph is read from the same file
 * both packages read, so there is still one source of truth.
 */
function drizzleDirectory(): string {
  const candidates = [
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      path.resolve(process.cwd(), '../../packages/db/drizzle'),
    ),
    path.resolve(process.cwd(), 'packages/db/drizzle'),
    path.resolve(process.cwd(), path.resolve(process.cwd(), '../../packages/db/drizzle')),
  ];
  return (
    candidates.find((candidate) => existsSync(path.join(candidate, 'meta', '_journal.json'))) ??
    candidates[0] ??
    ''
  );
}

function migrationSql(): string {
  const drizzle = drizzleDirectory();
  const journal = JSON.parse(readFileSync(path.join(drizzle, 'meta', '_journal.json'), 'utf8')) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  // Each file is split on its own statement breakpoints and rejoined with a
  // semicolon, exactly as `routes/execution.test.ts` does it. Joining the files
  // *with* a literal `--> statement-breakpoint` instead — the obvious reading of
  // the format — produces `--> ;` where a file already ended in one, which PGlite
  // rejects at position 4 of the whole script.
  return journal.entries
    .slice()
    .sort((left, right) => left.idx - right.idx)
    .map((entry) =>
      readFileSync(path.join(drizzle, `${entry.tag}.sql`), 'utf8')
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

/**
 * A response is one object carrying the array its contract declares under `cells`.
 *
 * Asserted inline rather than through a schema imported from the web client: the
 * client owns its copy of the shape, and a server test that reached across the
 * workspace to read it would fail for the wrong reason when the two disagreed.
 */
function hasCells(body: unknown): boolean {
  return (
    typeof body === 'object' && body !== null && Array.isArray((body as { cells?: unknown }).cells)
  );
}

/** Same for the structure endpoint, whose payload is `findings`. */
function hasFindings(body: unknown): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    Array.isArray((body as { findings?: unknown }).findings)
  );
}

/** The routes behind the real error boundary, so a thrown DomainError becomes a response. */
function mounted(routes: Hono): Hono {
  const { onError } = createErrorBoundary({
    log: () => undefined,
    reportError: () => undefined,
    requestId: () => 'NO_REQUEST',
  });
  return new Hono().onError(onError).route('/', routes);
}

function harness(
  db: ReturnType<typeof drizzle<typeof schema>>,
  view: RepositoryView = literalView(NODE_REPO),
  started: string[] = [],
) {
  return mounted(
    createProjectsRoutes({
      db: db as never,
      workspaceId: 'ws-1',
      defaultWorkspace: 'ws-1',
      viewFor: () => view,
      startRun: async (input) => {
        started.push(input.commandId);
        return { runId: `run-${started.length}`, jobId: `job-${started.length}`, phase: 'queued' };
      },
    }),
  );
}

const post = (app: ReturnType<typeof harness>, path: string, body: unknown) =>
  app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('registering a repository by git URL', () => {
  it('stores the URL and seals the token in the vault, never on the row', async () => {
    const { client, db } = await migrated();
    try {
      const app = mounted(
        createProjectsRoutes({
          db: db as never,
          workspaceId: 'ws-1',
          defaultWorkspace: 'ws-1',
          viewFor: () => literalView(NODE_REPO),
          vaultSecret: 'v'.repeat(40),
          startRun: async () => ({ runId: 'r', jobId: 'j', phase: 'queued' }),
        }),
      );
      const response = await post(app, '/api/v1/projects', {
        name: 'Remote',
        slug: 'remote',
        gitUrl: 'https://github.com/example/remote.git',
        defaultBranch: 'trunk',
        token: 'synthetic-git-token-value',
      });
      expect(response.status).toBe(201);
      expect(JSON.stringify(await response.json())).not.toContain('synthetic-git-token');
      const [row] = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.slug, 'remote'));
      expect(row).toMatchObject({
        repoPath: null,
        repositoryUrl: 'https://github.com/example/remote.git',
        defaultBranch: 'trunk',
      });
      expect(JSON.stringify(row)).not.toContain('synthetic-git-token');
      const { readGitToken } = await import('../services/git-credential-service.js');
      const options = { db: db as never, workspaceId: 'ws-1', vaultSecret: 'v'.repeat(40) };
      expect(await readGitToken(options, row?.id ?? '')).toBe('synthetic-git-token-value');
      await expect(
        readGitToken({ ...options, vaultSecret: 'w'.repeat(40) }, row?.id ?? ''),
      ).rejects.toThrow();
    } finally {
      await client.close();
    }
  });

  it.each([
    [{ gitUrl: 'file:///etc/passwd' }],
    [{ gitUrl: 'ext::sh -c id' }],
    [{ gitUrl: 'https://user:pass@github.com/a/b.git' }],
    [{ gitUrl: 'https://github.com/a/b.git', repoPath: '/repos/x' }],
    [{}],
    [{ repoPath: '/repos/x', token: 'only-with-git' }],
  ])('refuses %j', async (body) => {
    const { client, db } = await migrated();
    try {
      const response = await post(harness(db), '/api/v1/projects', {
        name: 'X',
        slug: 'x',
        ...body,
      });
      expect(response.status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('refuses a token when the install has no vault secret', async () => {
    const { client, db } = await migrated();
    try {
      const response = await post(harness(db), '/api/v1/projects', {
        name: 'X',
        slug: 'x',
        gitUrl: 'https://github.com/a/b.git',
        token: 'synthetic',
      });
      expect(response.status).toBe(503);
    } finally {
      await client.close();
    }
  });
});

describe('registering a repository', () => {
  it('detects the ecosystem, the framework and the runnable command', async () => {
    const { client, db } = await migrated();
    try {
      const response = await post(harness(db), '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        project: { detectorVersion: number; profile: { ecosystem: string; commands: unknown[] } };
        commands: Array<{ id: string; argv: string[] }>;
      };
      expect(body.project.profile.ecosystem).toBe('node');
      expect(body.project.detectorVersion).toBe(1);
      expect(body.commands.length).toBeGreaterThan(0);
      // argv, never a string — the shape that makes a shell unavailable.
      expect(Array.isArray(body.commands[0]?.argv)).toBe(true);
      // The screen renders `label` and nothing else (`ConnectRepository.tsx`), and the web
      // client refuses a command without one, so a registration that drops it reads as a
      // failure to the person who just connected their repository (ledger REL-1).
      expect(body.commands[0]).toMatchObject({ label: body.commands[0]?.argv.join(' ') });
    } finally {
      await client.close();
    }
  });

  it('lets a checked-in lupin.config.json override the detection', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(
        db,
        literalView({
          ...NODE_REPO,
          'lupin.config.json': JSON.stringify({
            version: 1,
            commands: { unit: ['pytest', '-q', 'tests/unit'] },
          }),
        }),
      );
      const response = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const body = (await response.json()) as {
        project: { profile: { commands: Array<{ argv: string[]; category: string }> } };
      };
      const unit = body.project.profile.commands.find((command) => command.category === 'unit');
      expect(unit?.argv).toEqual(['pytest', '-q', 'tests/unit']);
    } finally {
      await client.close();
    }
  });

  it('refuses a slug that could escape a directory or a shell', async () => {
    const { client, db } = await migrated();
    try {
      const response = await post(harness(db), '/api/v1/projects', {
        name: 'Evil',
        slug: '../../etc/passwd',
        repoPath: '/repos/evil',
      });
      expect(response.status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('refuses a second project with the same slug', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      await post(app, '/api/v1/projects', { name: 'A', slug: 'svc', repoPath: '/repos/a' });
      const second = await post(app, '/api/v1/projects', {
        name: 'B',
        slug: 'svc',
        repoPath: '/repos/b',
      });
      // 409, and not a silent overwrite: two repositories sharing a slug would make
      // every per-project rollup ambiguous.
      expect(second.status).toBe(409);
    } finally {
      await client.close();
    }
  });

  it('reports an unreadable repository as a 4xx rather than registering a row', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db, {
        paths: async () => [],
        read: async () => {
          throw new Error('EACCES');
        },
      });
      const response = await post(app, '/api/v1/projects', {
        name: 'Broken',
        slug: 'broken',
        repoPath: '/repos/broken',
      });
      expect(response.status).toBeGreaterThanOrEqual(400);
      const listed = await app.request('/api/v1/projects');
      const body = (await listed.json()) as { projects: unknown[] };
      // A row that cannot be detected is a row every later command fails against.
      expect(body.projects).toHaveLength(0);
    } finally {
      await client.close();
    }
  });
});

describe('starting a run takes a command id, never an executable', () => {
  it('starts the command the profile declares', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db, literalView(NODE_REPO), []);
      const created = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { project } = (await created.json()) as {
        project: { id: string; profile: { commands: Array<{ id: string }> } };
      };
      const started: string[] = [];
      const runnable = mounted(
        createProjectsRoutes({
          db: db as never,
          workspaceId: 'ws-1',
          defaultWorkspace: 'ws-1',
          viewFor: () => literalView(NODE_REPO),
          startRun: async (input) => {
            started.push(input.commandId);
            return { runId: 'run-1', jobId: 'job-1', phase: 'queued' };
          },
        }),
      );
      const response = await post(runnable, `/api/v1/projects/${project.id}/run.start`, {
        commandId: 'node.test',
        idempotencyKey: 'k1',
      });
      expect(response.status).toBe(202);
      expect(started).toEqual(['node.test']);
    } finally {
      await client.close();
    }
  });

  it('hands the runner the argv it resolved, so the job can actually execute it', async () => {
    // The job used to carry only `commandId`. The runner reads `configuration.command`,
    // so a project run arrived with no command at all and could not run what was chosen.
    const { client, db } = await migrated();
    try {
      const app = harness(db, literalView(NODE_REPO), []);
      const created = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { project } = (await created.json()) as { project: { id: string } };
      const commands: unknown[] = [];
      const runnable = mounted(
        createProjectsRoutes({
          db: db as never,
          workspaceId: 'ws-1',
          defaultWorkspace: 'ws-1',
          viewFor: () => literalView(NODE_REPO),
          startRun: async (input) => {
            commands.push(input.command);
            return { runId: 'run-1', jobId: 'job-1', phase: 'queued' };
          },
        }),
      );
      // A profile command: a suite, held to the artifact rule.
      await post(runnable, `/api/v1/projects/${project.id}/run.start`, {
        commandId: 'node.test',
        idempotencyKey: 'k1',
      });
      // A script only the scan knows: a tool, whose verdict is its exit code.
      const scripted = await post(runnable, `/api/v1/projects/${project.id}/run.start`, {
        commandId: 'script:.:test:e2e',
        idempotencyKey: 'k2',
      });
      expect(scripted.status).toBe(202);
      expect(commands).toEqual([
        expect.objectContaining({ argv: ['pnpm', 'test'], evidence: 'artifact' }),
        expect.objectContaining({
          argv: ['pnpm', 'run', 'test:e2e'],
          workingDirectory: '.',
          evidence: 'exit-code',
          // The checkout the runner must execute in, so it is not its own root by default.
          repository: '/repos/svc',
        }),
      ]);
    } finally {
      await client.close();
    }
  });

  it('serves the repository scan, and refuses a project with no path to scan', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db, literalView(NODE_REPO), []);
      const created = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { project } = (await created.json()) as { project: { id: string } };
      const response = await app.request(`/api/v1/projects/${project.id}/scan?fresh=1`);
      expect(response.status).toBe(200);
      const scan = RepoScanSchema.parse(await response.json());
      expect(scan.tools.map((tool) => tool.id)).toEqual(['script:.:test', 'script:.:test:e2e']);
      expect(scan.detected.map((tool) => tool.id)).toEqual(
        expect.arrayContaining(['vitest', 'playwright']),
      );

      await db
        .update(schema.projects)
        .set({ repoPath: null })
        .where(eq(schema.projects.id, project.id));
      const pathless = await app.request(`/api/v1/projects/${project.id}/scan?fresh=1`);
      expect(pathless.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(await pathless.json())).toMatch(/no repository path/u);
    } finally {
      await client.close();
    }
  });

  it('refuses an unknown command id rather than running a nearby one', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      const created = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { project } = (await created.json()) as { project: { id: string } };
      const started: string[] = [];
      const app2 = mounted(
        createProjectsRoutes({
          db: db as never,
          workspaceId: 'ws-1',
          defaultWorkspace: 'ws-1',
          viewFor: () => literalView(NODE_REPO),
          startRun: async (input) => {
            started.push(input.commandId);
            return { runId: 'r', jobId: 'j', phase: 'queued' };
          },
        }),
      );
      const response = await post(app2, `/api/v1/projects/${project.id}/run.start`, {
        commandId: 'node.test.e2e.deploy',
        idempotencyKey: 'k1',
      });
      expect(response.status).toBe(404);
      expect(started).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it('requires an idempotency key, so a double tap is one run', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      const created = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { project } = (await created.json()) as { project: { id: string } };
      const response = await post(app, `/api/v1/projects/${project.id}/run.start`, {
        commandId: 'node.test',
      });
      expect(response.status).toBe(400);
    } finally {
      await client.close();
    }
  });
});

describe('the score is served with the term that limited it', () => {
  it('returns a schema-valid score whose capping row is named', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      const created = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { project } = (await created.json()) as { project: { id: string } };

      const response = await app.request(`/api/v1/projects/${project.id}/qa/score`);
      const body = (await response.json()) as unknown;

      // The schema, not a hand-written assertion: `cappedBy` and `cappingValue`
      // are required, so a score without them cannot be served at all.
      expect(QaScoreSchema.safeParse(body).success).toBe(true);
      const score = body as { total: number; cappedBy: string; cells: unknown[] };
      expect(score.total).toBe(0);
      expect(score.cappedBy).toBeTypeOf('string');
      expect(score.cells).toHaveLength(15);
    } finally {
      await client.close();
    }
  });

  it('reports zero infra failures when nothing has run', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      const created = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { project } = (await created.json()) as { project: { id: string } };
      const response = await app.request(`/api/v1/projects/${project.id}/qa/score`);
      const body = (await response.json()) as {
        provenance: { infraFailedRate: number; runsRead: number };
      };
      expect(body.provenance.runsRead).toBe(0);
      expect(body.provenance.infraFailedRate).toBe(0);
    } finally {
      await client.close();
    }
  });

  it('serves the gap queue and names what would close each gap', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      const created = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { project } = (await created.json()) as { project: { id: string } };
      const response = await app.request(`/api/v1/projects/${project.id}/qa/gaps`);
      const body = (await response.json()) as {
        gaps: Array<{ cell: string; cheapestClosure: string; potential: number }>;
      };
      expect(body.gaps.length).toBe(15);
      for (const gap of body.gaps) {
        expect(gap.cheapestClosure.length).toBeGreaterThan(0);
        expect(gap.cell).toMatch(
          /^(unit|integration|e2e|performance|security):(backend|frontend|platform)$/u,
        );
      }
    } finally {
      await client.close();
    }
  });

  it('404s a project that does not exist rather than scoring an empty install', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      const response = await app.request(
        '/api/v1/projects/00000000-0000-4000-8000-00000000dead/qa/score',
      );
      expect(response.status).toBe(404);
    } finally {
      await client.close();
    }
  });
});

describe('stopping a run records why', () => {
  it('requires a reason, because an interruption with none is indistinguishable from a crash', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      const response = await post(app, '/api/v1/runs/run-1/stop', {});
      expect(response.status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('404s a run that does not exist', async () => {
    // A well-formed uuid that names no row. A *malformed* id is a different
    // answer: `runs.id` is a uuid column, so `'missing'` is rejected by
    // PostgreSQL as `22P02` and correctly surfaces as a 400 rather than a 404 —
    // the client sent a broken request, not a request for something absent.
    const { client, db } = await migrated();
    try {
      const app = harness(db);
      const response = await post(app, '/api/v1/runs/00000000-0000-4000-8000-00000000dead/stop', {
        reason: 'operator changed their mind',
      });
      expect(response.status).toBe(404);
    } finally {
      await client.close();
    }
  });
});

describe('every remaining endpoint of the group is reachable and validated', () => {
  /**
   * The endpoints a reader reaches from the sidebar.
   *
   * Twelve routes and eight of them were untested, which means eight could return a
   * body no client had ever parsed. Each one is exercised here for the property that
   * matters rather than for a status code: **it answers with the shape the contract
   * declares**, because a route that answers 200 with an unvalidated body is the
   * same defect as an adapter that ingests a malformed artifact.
   */
  async function registered() {
    const { client, db } = await migrated();
    const app = harness(db);
    const created = await post(app, '/api/v1/projects', {
      name: 'Service',
      slug: 'svc',
      repoPath: '/repos/svc',
    });
    const { project } = (await created.json()) as { project: { id: string } };
    return { client, db, app, projectId: project.id };
  }

  it('lists a project and its commands', async () => {
    const { client, app, projectId } = await registered();
    try {
      const detail = await app.request(`/api/v1/projects/${projectId}`);
      const body = (await detail.json()) as { project: { slug: string }; commands: unknown[] };
      expect(body.project.slug).toBe('svc');
      expect(body.commands.length).toBeGreaterThan(0);

      const commands = await app.request(`/api/v1/projects/${projectId}/commands`);
      expect(((await commands.json()) as { commands: unknown[] }).commands.length).toBeGreaterThan(
        0,
      );

      const list = await app.request('/api/v1/projects');
      expect(((await list.json()) as { projects: unknown[] }).projects).toHaveLength(1);
    } finally {
      await client.close();
    }
  });

  it('re-runs detection and replaces the stored profile', async () => {
    const { client, app, projectId } = await registered();
    try {
      const before = await app.request(`/api/v1/projects/${projectId}`);
      const beforeBody = (await before.json()) as { project: { detectorVersion: number } };

      const response = await app.request(`/api/v1/projects/${projectId}/detect`, {
        method: 'POST',
      });
      // **200, not 422.** This used to answer 422 for every project, always, because
      // it re-registered the row with its own slug and collided with itself — and it
      // is the button a reader presses after changing their `package.json`.
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        profile: { ecosystem: string | null };
        evidence: string[];
      };
      expect(body.profile.ecosystem).toBe('node');
      expect(body.evidence.length).toBeGreaterThan(0);
      expect(beforeBody.project.detectorVersion).toBe(1);

      // And the stored row now carries the refreshed profile, so a later read agrees.
      const after = await app.request(`/api/v1/projects/${projectId}`);
      expect(
        ((await after.json()) as { project: { detectorVersion: number } }).project.detectorVersion,
      ).toBe(1);
    } finally {
      await client.close();
    }
  });

  it('refuses to re-detect a project whose row has no repository path', async () => {
    const { client, db, app, projectId } = await registered();
    try {
      // A row migrated in from before the column existed, or one whose path was
      // cleared. Re-running detection would otherwise read `.` — the runner's own
      // working directory — and report whatever manifests happened to be there as this
      // customer's project. The refusal is the whole value of this branch.
      await db
        .update(schema.projects)
        .set({ repoPath: null })
        .where(eq(schema.projects.id, projectId));

      const response = await app.request(`/api/v1/projects/${projectId}/detect`, {
        method: 'POST',
      });
      expect(response.status).toBe(400);
      expect(await response.text()).toMatch(/no repository path/iu);
    } finally {
      await client.close();
    }
  });

  it('refuses a diff whose two ends read the same rows', async () => {
    const { client, app, projectId } = await registered();
    try {
      // The project has never run, so both readings read no rows and nothing moved.
      // **This used to answer 200 with an empty `contributions` array**, and the
      // comment beside it called that "a true answer rather than an error" — which is
      // what let the defect survive review. It is not an answer: nothing was compared.
      // A `ScoreDelta` whose every contribution must cite evidence would otherwise
      // have rendered a confident, sourced, wrong diff.
      const response = await app.request(
        `/api/v1/projects/${projectId}/qa/score/diff?since=2026-10-01T00:00:00.000Z`,
      );
      expect(response.status).toBe(400);
      expect(await response.text()).toMatch(/nothing to nothing/iu);
    } finally {
      await client.close();
    }
  });

  it('serves a real diff once `since` selects a different window', async () => {
    const { client, db, app, projectId } = await registered();
    try {
      // Two runs, one either side of `since`. The first observes a passing security
      // test; the second observes it failing. Before this fix the two reads were
      // unfiltered, so both ends saw both runs and the diff was empty — which the
      // endpoint's own comment called "a true answer rather than an error".
      //
      // **Dated in 2020, deliberately.** The current reading is taken at
      // `new Date().toISOString()`, so any fixture near "today" makes this test
      // correct until the calendar moves past it — and a test that expires is a
      // test that was lying about the time it proved something.
      await client.query(
        `INSERT INTO runs (id, workspace_id, project_id, started_at, phase, outcome)
         VALUES
           ('00000000-0000-4000-8000-00000000bbb1', 'ws-1', $1, '2020-01-01T00:00:00.000Z', 'complete', 'passed'),
           ('00000000-0000-4000-8000-00000000bbb2', 'ws-1', $1, '2020-06-01T00:00:00.000Z', 'complete', 'failed')`,
        [projectId],
      );
      const result = (runId: string, status: 'passed' | 'failed') => ({
        identity: { runId, projectId },
        metadata: {
          fingerprint: 'zap/auth-check',
          category: 'security',
          surface: 'backend',
          assertionCount: 2,
          trivialAssertionCount: 0,
          touchedIo: true,
        },
        provenance: { commitSha: 'c1' },
        attempts: [{ testId: 'zap/auth-check', status, durationMs: 25 }],
      });
      await db.insert(schema.canonicalRunResults).values([
        {
          workspaceId: 'ws-1',
          runId: '00000000-0000-4000-8000-00000000bbb1',
          fingerprint: 'zap/auth-check',
          result: result('00000000-0000-4000-8000-00000000bbb1', 'passed'),
        },
        {
          workspaceId: 'ws-1',
          runId: '00000000-0000-4000-8000-00000000bbb2',
          fingerprint: 'zap/auth-check',
          result: result('00000000-0000-4000-8000-00000000bbb2', 'failed'),
        },
      ]);

      const response = await app.request(
        `/api/v1/projects/${projectId}/qa/score/diff?since=2020-03-01T00:00:00.000Z`,
      );
      expect(response.status).toBe(200);
      const delta = ScoreDeltaSchema.parse(await response.json());
      expect(delta.projectId).toBe(projectId);
      expect(delta.from).toBe('2020-03-01T00:00:00.000Z');
      // **Non-empty, and every contribution cites a row.** This is what the endpoint
      // could not produce before: a window that actually advances.
      expect(delta.contributions.length).toBeGreaterThan(0);
      for (const contribution of delta.contributions) {
        expect(contribution.evidence.length, contribution.cause).toBeGreaterThan(0);
      }
    } finally {
      await client.close();
    }
  });

  it('refuses a diff with no `since`, because an instant is the only anchor there is', async () => {
    const { client, app, projectId } = await registered();
    try {
      // There is no stored score to diff against, and that is deliberate — a
      // `health_scores` table would be a fourth `no-second-authority` number. So the
      // caller names the instant to recompute from, and omitting it would mean guessing
      // one.
      expect((await app.request(`/api/v1/projects/${projectId}/qa/score/diff`)).status).toBe(400);
      expect(
        (await app.request(`/api/v1/projects/${projectId}/qa/score/diff?since=yesterday`)).status,
      ).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('serves hollow, flaky and structure as their declared shapes', async () => {
    const { client, app, projectId } = await registered();
    try {
      const hollow = await app.request(`/api/v1/projects/${projectId}/qa/hollow`);
      expect(
        hasCells(await hollow.json()),
        'a client that cannot parse /qa/hollow has a screen that renders nothing',
      ).toBe(true);

      const flaky = await app.request(`/api/v1/projects/${projectId}/qa/flaky`);
      expect(hasCells(await flaky.json())).toBe(true);

      const structure = await app.request(`/api/v1/projects/${projectId}/qa/structure`);
      expect(hasFindings(await structure.json())).toBe(true);
    } finally {
      await client.close();
    }
  });

  it('answers the copilot with a schema-valid, evidence-bearing set of suggestions', async () => {
    const { client, app, projectId } = await registered();
    try {
      const response = await post(app, `/api/v1/projects/${projectId}/copilot/answer`, {
        question: 'what is wrong?',
      });
      const body = (await response.json()) as unknown;
      expect(CopilotAnswerSchema.safeParse(body).success).toBe(true);
      const answer = body as {
        suggestions: Array<{ evidence: unknown[] }>;
        derivedFrom: { cappedBy: string };
      };
      // Asserted through the parsed body, not through the schema: the schema's
      // `.min(1)` is the rule and this is the consequence of it.
      expect(answer.suggestions.length).toBeGreaterThan(0);
      for (const suggestion of answer.suggestions) {
        expect(suggestion.evidence.length).toBeGreaterThan(0);
      }
      expect(answer.derivedFrom.cappedBy).toBeTypeOf('string');
    } finally {
      await client.close();
    }
  });

  it('rejects a copilot question that is not a question', async () => {
    const { client, app, projectId } = await registered();
    try {
      expect(
        (await post(app, `/api/v1/projects/${projectId}/copilot/answer`, { question: '' })).status,
      ).toBe(400);
      const long = await post(app, `/api/v1/projects/${projectId}/copilot/answer`, {
        question: 'x'.repeat(501),
      });
      expect(long.status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('rejects a run.start whose body is not JSON, rather than reporting a server fault', async () => {
    const { client, app, projectId } = await registered();
    try {
      // `context.req.json()` **rejects** on a malformed body. A route that only
      // throws `DomainError` would surface that rejection as a 500 — telling an
      // operator their request was our fault when they sent one byte of punctuation
      // short of JSON.
      const response = await app.request(`/api/v1/projects/${projectId}/run.start`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{ not json',
      });
      expect(response.status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('refuses a config override that is not valid JSON, by name', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(
        db,
        literalView({ ...NODE_REPO, 'lupin.config.json': '{ "version": 1, ' }),
      );
      // A customer with one missing brace must be told **which file** to fix. The
      // alternative — treating it as absent and silently falling back to detection —
      // would make the override they wrote look like it had been honoured.
      const response = await post(app, '/api/v1/projects', {
        name: 'Service',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      expect(response.status).toBe(400);
      expect(await response.text()).toContain('lupin.config.json');
    } finally {
      await client.close();
    }
  });

  it('registers a repository no detector recognises, with no proposal to show', async () => {
    const { client, db } = await migrated();
    try {
      const app = harness(db, literalView({ 'README.md': '# just words\n' }));
      const response = await post(app, '/api/v1/projects', {
        name: 'Docs',
        slug: 'docs',
        repoPath: '/repos/docs',
      });
      // Registered, not refused: the row is what an operator then attaches a
      // **declared** command to. Refusing it would make the only way to run a suite
      // the detector cannot recognise "no row at all".
      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        project: { profile: { ecosystem: string | null } };
        commands: unknown[];
      };
      expect(body.project.profile.ecosystem).toBeNull();
      expect(body.commands).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it('rejects a project body that is not one', async () => {
    const { client, app } = await registered();
    try {
      for (const body of [{}, { name: 'x' }, { name: 'x', slug: 'y' }]) {
        expect((await post(app, '/api/v1/projects', body)).status, JSON.stringify(body)).toBe(400);
      }
      const malformed = await app.request('/api/v1/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{ not json',
      });
      expect(malformed.status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('404s a run.start on a project that does not exist, rather than starting something', async () => {
    const { client } = await registered();
    try {
      const started: string[] = [];
      const app2 = mounted(
        createProjectsRoutes({
          db: drizzle(client, { schema }) as never,
          workspaceId: 'ws-1',
          defaultWorkspace: 'ws-1',
          viewFor: () => literalView(NODE_REPO),
          startRun: async (input) => {
            started.push(input.commandId);
            return { runId: 'r', jobId: 'j', phase: 'queued' };
          },
        }),
      );
      const response = await post(
        app2,
        '/api/v1/projects/00000000-0000-4000-8000-00000000dead/run.start',
        {
          commandId: 'node.test',
          idempotencyKey: 'k1',
        },
      );
      expect(response.status).toBe(404);
      expect(started).toEqual([]);
    } finally {
      await client.close();
    }
  });
});

/**
 * The history behind the trend lines, and the readiness card.
 *
 * Over the real migration graph, because the claims are about the primary key (one reading
 * per hour) and the workspace column (a project id from another workspace finds nothing),
 * neither of which a mock could fail.
 */
describe('history and readiness', () => {
  const REPORTED: Readonly<Record<string, string>> = {
    ...NODE_REPO,
    'coverage/lcov.info': 'SF:a.ts\nLF:10\nLH:8\nend_of_record\n',
  };

  function withReliability(
    db: ReturnType<typeof drizzle<typeof schema>>,
    options: {
      workspaceId?: string;
      now: () => Date;
      store?: InMemoryExecutionStore;
      openQuarantine?: number | ((projectId: string) => number);
    },
  ) {
    return mounted(
      createProjectsRoutes({
        db: db as never,
        workspaceId: options.workspaceId ?? 'ws-1',
        defaultWorkspace: 'ws-1',
        viewFor: () => literalView(REPORTED),
        // A scanner with no cache, so two scans in one test read the view twice.
        startRun: async () => ({ runId: 'run-1', jobId: 'job-1', phase: 'queued' }),
        reliability: {
          store: options.store ?? new InMemoryExecutionStore(),
          openQuarantine: async (projectId: string) =>
            typeof options.openQuarantine === 'function'
              ? options.openQuarantine(projectId)
              : (options.openQuarantine ?? 0),
          now: options.now,
        },
      }),
    );
  }

  async function register(app: ReturnType<typeof withReliability>): Promise<string> {
    const response = await post(app, '/api/v1/projects', {
      name: 'Service',
      slug: 'svc',
      repoPath: '/repos/svc',
    });
    return ((await response.json()) as { project: { id: string } }).project.id;
  }

  it('records one reading an hour on scan, and serves it as history', async () => {
    const { client, db } = await migrated();
    try {
      let now = new Date('2026-10-20T10:05:00.000Z');
      const app = withReliability(db, { now: () => now });
      const id = await register(app);
      const empty = ProjectHistorySchema.parse(
        await (await app.request(`/api/v1/projects/${id}/history`)).json(),
      );
      expect(empty).toEqual({ projectId: id, days: 30, points: [], collectingSince: null });

      expect((await app.request(`/api/v1/projects/${id}/scan`)).status).toBe(200);
      now = new Date('2026-10-20T10:40:00.000Z');
      await app.request(`/api/v1/projects/${id}/scan?fresh=1`);
      now = new Date('2026-10-20T11:01:00.000Z');
      await app.request(`/api/v1/projects/${id}/scan?fresh=1`);

      const history = ProjectHistorySchema.parse(
        await (await app.request(`/api/v1/projects/${id}/history?days=7`)).json(),
      );
      // Three scans across two hours are two readings.
      expect(history.points.map((point) => point.at)).toEqual([
        '2026-10-20T10:05:00.000Z',
        '2026-10-20T11:01:00.000Z',
      ]);
      expect(history.points[0]).toMatchObject({ coverage: 80, flakyTests: 0 });
      expect(history.collectingSince).toBe('2026-10-20T10:05:00.000Z');
      expect(history.days).toBe(7);
    } finally {
      await client.close();
    }
  });

  it('never serves one workspace’s history to another', async () => {
    const { client, db } = await migrated();
    try {
      const now = () => new Date('2026-10-20T10:05:00.000Z');
      const mine = withReliability(db, { now });
      const id = await register(mine);
      await mine.request(`/api/v1/projects/${id}/scan`);

      const theirs = withReliability(db, { now, workspaceId: 'ws-2' });
      expect((await theirs.request(`/api/v1/projects/${id}/history`)).status).toBe(404);
      expect((await theirs.request(`/api/v1/projects/${id}/readiness`)).status).toBe(404);
      // And below the route: the read itself is scoped, not only the project lookup.
      const leaked = await readHistory(
        { db: db as never, workspaceId: 'ws-2' },
        id,
        new Date('2026-01-01T00:00:00.000Z'),
      );
      expect(leaked).toEqual({ points: [], collectingSince: null });
    } finally {
      await client.close();
    }
  });

  it('cascades a project’s history away with the project', async () => {
    const { client, db } = await migrated();
    try {
      const app = withReliability(db, { now: () => new Date('2026-10-20T10:05:00.000Z') });
      const id = await register(app);
      await app.request(`/api/v1/projects/${id}/scan`);
      await db.delete(schema.projects).where(eq(schema.projects.id, id));
      expect(await db.select().from(schema.scanSnapshots)).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it('answers readiness with every reason, and never a silent go on an empty install', async () => {
    const { client, db } = await migrated();
    try {
      const app = withReliability(db, {
        now: () => new Date('2026-10-20T10:05:00.000Z'),
        openQuarantine: 2,
      });
      const id = await register(app);
      const card = ReleaseReadinessCardSchema.parse(
        await (await app.request(`/api/v1/projects/${id}/readiness`)).json(),
      );
      expect(card.verdict).toBe('caution');
      const levels = Object.fromEntries(card.reasons.map((reason) => [reason.code, reason.level]));
      expect(levels).toMatchObject({
        gate: 'unknown',
        activity: 'unknown',
        coverage: 'unknown',
        quarantine: 'caution',
      });
    } finally {
      await client.close();
    }
  });

  it('reads the release branch only, under the workspace policy, with this project’s quarantine', async () => {
    const { client, db } = await migrated();
    try {
      const store = new InMemoryExecutionStore();
      const now = new Date('2026-10-20T10:05:00.000Z');
      const app = withReliability(db, {
        now: () => now,
        store,
        openQuarantine: (projectId) => (projectId === id ? 0 : 5),
      });
      const id = await register(app);
      await db
        .update(schema.projects)
        .set({ defaultBranch: 'main' })
        .where(eq(schema.projects.id, id));
      await store.createPolicy({ ...defaultPolicy('ws-1'), maxFlakyRate: 20 });
      const { run } = await store.create({ projectId: id }, 'k1', 'ws-1');
      const at = now.toISOString();
      const finished = (
        runId: string,
        branch: string,
        outcome: 'passed' | 'failed',
        counts: { failed: number; flaky: number },
      ): ExecutionRun => ({
        ...run,
        id: runId,
        branch,
        phase: 'complete',
        outcome,
        createdAt: at,
        completedAt: at,
        summary: {
          total: 10,
          passed: 10 - counts.failed - counts.flaky,
          failed: counts.failed,
          flaky: counts.flaky,
          skipped: 0,
          blocked: 0,
          unknown: 0,
          durationMs: 1,
        },
      });
      // A green main with one flaky test in ten, and a red feature branch.
      vi.spyOn(store, 'listRuns').mockResolvedValue({
        runs: [
          finished('r-feature', 'feature/x', 'failed', { failed: 10, flaky: 0 }),
          finished('r-main', 'main', 'passed', { failed: 0, flaky: 1 }),
        ],
        hasMore: false,
      });
      const card = ReleaseReadinessCardSchema.parse(
        await (await app.request(`/api/v1/projects/${id}/readiness?days=7`)).json(),
      );
      const reason = (code: string) => card.reasons.find((item) => item.code === code);
      // The feature branch is not the release: one run, and it passed.
      expect(reason('activity')).toMatchObject({ message: '1 run in the window' });
      expect(reason('pass-rate')).toMatchObject({ level: 'go' });
      // 10% flaky is inside the workspace policy's 20%, not the default's 0%.
      expect(reason('flaky')).toMatchObject({ level: 'go' });
      // Another project's pending quarantine is not this project's.
      expect(reason('quarantine')).toMatchObject({ level: 'go' });
      // And a branch can still be asked for by name.
      const feature = ReleaseReadinessCardSchema.parse(
        await (
          await app.request(`/api/v1/projects/${id}/readiness?days=7&branch=feature%2Fx`)
        ).json(),
      );
      expect(feature.verdict).toBe('no-go');
    } finally {
      await client.close();
    }
  });

  it('reads the project’s runs and its coverage readings into the card', async () => {
    const { client, db } = await migrated();
    try {
      const store = new InMemoryExecutionStore();
      let now = new Date('2026-10-20T09:05:00.000Z');
      const app = withReliability(db, { now: () => now, store });
      const id = await register(app);
      await app.request(`/api/v1/projects/${id}/scan`);
      now = new Date('2026-10-20T10:05:00.000Z');
      await app.request(`/api/v1/projects/${id}/scan?fresh=1`);
      await store.create({ projectId: id }, 'k1', 'ws-1');
      await store.create({ projectId: 'someone-else' }, 'k2', 'ws-1');
      const card = ReleaseReadinessCardSchema.parse(
        await (await app.request(`/api/v1/projects/${id}/readiness?days=7`)).json(),
      );
      const activity = card.reasons.find((reason) => reason.code === 'activity');
      expect(activity).toMatchObject({ level: 'go', message: '1 run in the window' });
      // Two readings at 80%: known, and holding.
      expect(card.reasons.find((reason) => reason.code === 'coverage')).toMatchObject({
        level: 'go',
        message: 'Coverage holds at 80.0%',
      });
    } finally {
      await client.close();
    }
  });
});

describe('GET /api/v1/projects/:id/pulse (plan 1795712849115 task 14)', () => {
  const migratedPulse = migrated;

  /** A store whose finished runs are given, so both windows hold verdicts. */
  function storeOf(runs: unknown[], asked: string[] = []) {
    return {
      listRuns: async (workspaceId: string) => {
        asked.push(workspaceId);
        return { runs, hasMore: false };
      },
    } as unknown as InMemoryExecutionStore;
  }

  const finished = (
    projectId: string,
    createdAt: string,
    outcome: 'passed' | 'failed',
    failing: string[] = [],
  ) => ({
    id: `${createdAt}-${outcome}`,
    projectId,
    createdAt,
    outcome,
    policyEvaluation: null,
    tests: failing.map((title) => ({ id: title, title, file: 'a.spec.ts', status: 'failed' })),
    summary: {
      total: 10,
      passed: 10 - failing.length,
      failed: failing.length,
      flaky: 0,
      skipped: 0,
      blocked: 0,
      unknown: 0,
      durationMs: null,
    },
  });

  function app(
    db: Awaited<ReturnType<typeof migratedPulse>>['db'],
    store: InMemoryExecutionStore,
    workspaceId = 'ws-1',
  ) {
    return mounted(
      createProjectsRoutes({
        db: db as never,
        workspaceId,
        defaultWorkspace: 'ws-1',
        viewFor: () => literalView(NODE_REPO),
        startRun: async () => ({ runId: 'run-1', jobId: 'job-1', phase: 'queued' }),
        reliability: {
          store,
          openQuarantine: async () => 0,
          now: () => new Date('2026-10-20T12:00:00.000Z'),
        },
      }),
    );
  }

  it('is unknown on an install with nothing to compare, never steady or better', async () => {
    const { client, db } = await migratedPulse();
    try {
      const routes = app(db, storeOf([]));
      const response = await post(routes, '/api/v1/projects', {
        name: 'Svc',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { id } = ((await response.json()) as { project: { id: string } }).project;
      const pulse = QualityPulseSchema.parse(
        await (await routes.request(`/api/v1/projects/${id}/pulse`)).json(),
      );
      expect(pulse).toMatchObject({ direction: 'unknown', cause: null, windowDays: 7 });
    } finally {
      await client.close();
    }
  });

  it('says worse when tests started failing this week, naming the cause', async () => {
    const { client, db } = await migratedPulse();
    try {
      const routes = app(db, storeOf([]));
      const response = await post(routes, '/api/v1/projects', {
        name: 'Svc',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { id } = ((await response.json()) as { project: { id: string } }).project;
      const runs = [
        finished(id, '2026-10-10T10:00:00.000Z', 'passed'),
        finished(id, '2026-10-11T10:00:00.000Z', 'passed'),
        finished(id, '2026-10-18T10:00:00.000Z', 'failed', ['pays', 'refunds', 'ships']),
        finished(id, '2026-10-19T10:00:00.000Z', 'passed'),
        // Another project's failure is not this project's news.
        finished('someone-else', '2026-10-19T11:00:00.000Z', 'failed', ['x', 'y', 'z', 'w']),
      ];
      const asked: string[] = [];
      const pulse = QualityPulseSchema.parse(
        await (
          await app(db, storeOf(runs, asked)).request(`/api/v1/projects/${id}/pulse?days=7`)
        ).json(),
      );
      // The runs are read for this workspace and no other.
      expect(new Set(asked)).toEqual(new Set(['ws-1']));
      expect(pulse.direction).toBe('worse');
      // A 50-point fall is a hundred times its noise; three new failing tests are three.
      expect(pulse.cause).toEqual({ vital: 'pass-rate', text: 'Pass rate fell 50.0 pts' });
      expect(pulse.vitals.find((vital) => vital.id === 'failing-tests')).toMatchObject({
        current: 3,
        previous: 0,
        direction: 'worse',
      });
      expect(pulse.vitals.find((vital) => vital.id === 'pass-rate')).toMatchObject({
        current: 50,
        previous: 100,
        direction: 'worse',
      });
    } finally {
      await client.close();
    }
  });

  it("never answers for another workspace's project", async () => {
    const { client, db } = await migratedPulse();
    try {
      const mine = app(db, storeOf([]));
      const response = await post(mine, '/api/v1/projects', {
        name: 'Svc',
        slug: 'svc',
        repoPath: '/repos/svc',
      });
      const { id } = ((await response.json()) as { project: { id: string } }).project;
      expect(
        (await app(db, storeOf([]), 'ws-2').request(`/api/v1/projects/${id}/pulse`)).status,
      ).toBe(404);
    } finally {
      await client.close();
    }
  });
});

describe('GET /api/v1/quality/index (QA OS W2)', () => {
  function storeOf(runs: unknown[]) {
    return {
      listRuns: async () => ({ runs, hasMore: false }),
    } as unknown as InMemoryExecutionStore;
  }

  const finished = (
    projectId: string,
    createdAt: string,
    outcome: 'passed' | 'failed',
    durationMs: number,
    failing: string[] = [],
  ) => ({
    id: `${createdAt}-${outcome}`,
    projectId,
    createdAt,
    startedAt: createdAt,
    outcome,
    policyEvaluation: null,
    tests: failing.map((title) => ({ id: title, title, file: 'a.spec.ts', status: 'failed' })),
    summary: {
      total: 10,
      passed: 10 - failing.length,
      failed: failing.length,
      flaky: 0,
      skipped: 0,
      blocked: 0,
      unknown: 0,
      durationMs,
    },
  });

  function app(
    db: Awaited<ReturnType<typeof migrated>>['db'],
    store: InMemoryExecutionStore,
    workspaceId = 'ws-1',
  ) {
    return mounted(
      createProjectsRoutes({
        db: db as never,
        workspaceId,
        defaultWorkspace: 'ws-1',
        viewFor: () => literalView(NODE_REPO),
        startRun: async () => ({ runId: 'run-1', jobId: 'job-1', phase: 'queued' }),
        reliability: {
          store,
          openQuarantine: async () => 0,
          now: () => new Date('2026-10-20T12:00:00.000Z'),
        },
      }),
    );
  }

  async function projectIdOf(routes: ReturnType<typeof app>): Promise<string> {
    const response = await post(routes, '/api/v1/projects', {
      name: 'Svc',
      slug: 'svc',
      repoPath: '/repos/svc',
    });
    return ((await response.json()) as { project: { id: string } }).project.id;
  }

  it('returns six dimensions and marks the ones this install cannot measure unknown', async () => {
    const { client, db } = await migrated();
    try {
      const id = await projectIdOf(app(db, storeOf([])));
      const withRuns = app(
        db,
        storeOf([
          finished(id, '2026-10-19T09:00:00.000Z', 'passed', 120_000),
          finished(id, '2026-10-19T10:00:00.000Z', 'failed', 60_000, ['checkout']),
        ]),
      );
      const index = QualityIndexSchema.parse(
        await (await withRuns.request(`/api/v1/quality/index?projectId=${id}`)).json(),
      );

      expect(index.dimensions).toHaveLength(6);
      expect(
        index.dimensions.find((dimension) => dimension.dimension === 'stability')?.status,
      ).toBe('measured');
      // Speed is partial: the stores measure run and queue durations but not the slow-test
      // share, and a partial dimension is capped below 100 rather than filled.
      expect(index.dimensions.find((dimension) => dimension.dimension === 'speed')?.status).toBe(
        'partial',
      );
      expect(index.dimensions.find((dimension) => dimension.dimension === 'security')?.status).toBe(
        'unknown',
      );
      expect(index.composite).not.toBeNull();
      expect(index.composite).toBeLessThan(100);
      expect(index.unavailable).toContain('security');
    } finally {
      await client.close();
    }
  });

  it('refuses a read with no projectId', async () => {
    const { client, db } = await migrated();
    try {
      const response = await app(db, storeOf([])).request('/api/v1/quality/index');
      expect(response.status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it("does not read another workspace's project", async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const response = await app(db, storeOf([]), 'ws-2').request(
        `/api/v1/quality/index?projectId=${id}`,
      );
      expect(response.status).toBe(404);
    } finally {
      await client.close();
    }
  });

  it('lists the release sign-offs of a project', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const response = await routes.request(`/api/v1/projects/${id}/signoffs`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ signoffs: [] });
    } finally {
      await client.close();
    }
  });

  it('refuses a sign-off that carries no body', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const response = await routes.request(`/api/v1/projects/${id}/signoffs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      expect(response.status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('records one idempotent snapshot and serves it from the history', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const first = await routes.request(`/api/v1/quality/index/snapshot?projectId=${id}`, {
        method: 'POST',
      });
      const second = await routes.request(`/api/v1/quality/index/snapshot?projectId=${id}`, {
        method: 'POST',
      });
      expect(first.status, await first.clone().text()).toBe(200);
      expect(second.status).toBe(200);

      const history = await routes.request(`/api/v1/quality/index/history?projectId=${id}&days=30`);
      expect(history.status).toBe(200);
      const body = (await history.json()) as { points: Array<{ day: string }> };
      expect(body.points).toHaveLength(1);
      expect(body.points[0]?.day).toBe('2026-10-20');
    } finally {
      await client.close();
    }
  });

  it('refuses a snapshot and a history read with no projectId', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      expect(
        (await routes.request('/api/v1/quality/index/snapshot', { method: 'POST' })).status,
      ).toBe(400);
      expect((await routes.request('/api/v1/quality/index/history')).status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('names the best and worst measured project, and never ranks an unmeasured one', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const idA = await projectIdOf(routes);
      const createdB = await post(routes, '/api/v1/projects', {
        name: 'Bee',
        slug: 'bee',
        repoPath: '/repos/bee',
      });
      const idB = ((await createdB.json()) as { project: { id: string } }).project.id;
      const createdC = await post(routes, '/api/v1/projects', {
        name: 'See',
        slug: 'see',
        repoPath: '/repos/see',
      });
      const idC = ((await createdC.json()) as { project: { id: string } }).project.id;

      const withRuns = app(
        db,
        storeOf([
          finished(idA, '2026-10-19T09:00:00.000Z', 'passed', 120_000),
          finished(idB, '2026-10-19T09:00:00.000Z', 'failed', 600_000, ['checkout']),
          // Project C has no run: it is listed but cannot be picked as worst.
        ]),
      );
      const portfolio = QualityPortfolioSchema.parse(
        await (await withRuns.request('/api/v1/quality/portfolio')).json(),
      );
      expect(portfolio.projects.map((row) => row.projectId).sort()).toEqual([idA, idB, idC].sort());
      expect(portfolio.best).toBe(idA);
      expect(portfolio.worst).toBe(idB);
      expect(portfolio.projects.find((row) => row.projectId === idC)?.composite).toBeNull();

      const unmeasured = app(db, storeOf([]));
      const empty = QualityPortfolioSchema.parse(
        await (await unmeasured.request('/api/v1/quality/portfolio')).json(),
      );
      expect(empty.best).toBeNull();
      expect(empty.worst).toBeNull();
    } finally {
      await client.close();
    }
  });

  it('tags flaky, slow, new and always-failing tests, and honours a disabled rule', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const run = (
        createdAt: string,
        tests: Array<{ id: string; status: string; durationMs: number | null }>,
      ) => ({
        id: `${createdAt}-${tests[0]?.id ?? 'run'}`,
        projectId: id,
        createdAt,
        startedAt: createdAt,
        outcome: 'passed',
        policyEvaluation: null,
        tests: tests.map((test) => ({
          id: test.id,
          stableId: test.id,
          title: test.id,
          file: 'a.spec.ts',
          status: test.status,
          durationMs: test.durationMs,
        })),
        summary: {
          total: tests.length,
          passed: tests.filter((test) => test.status === 'passed').length,
          failed: tests.filter((test) => test.status === 'failed').length,
          flaky: tests.filter((test) => test.status === 'flaky').length,
          skipped: 0,
          blocked: 0,
          unknown: 0,
          durationMs: 1000,
        },
      });
      const withRuns = app(
        db,
        storeOf([
          run('2026-10-07T09:00:00.000Z', [{ id: 'checkout', status: 'passed', durationMs: 1000 }]),
          run('2026-10-08T09:00:00.000Z', [{ id: 'checkout', status: 'passed', durationMs: 1000 }]),
          run('2026-10-07T09:00:00.000Z', [{ id: 'search', status: 'passed', durationMs: 1000 }]),
          run('2026-10-14T09:00:00.000Z', [
            { id: 'checkout', status: 'passed', durationMs: 1000 },
            { id: 'search', status: 'failed', durationMs: 2000 },
          ]),
          run('2026-10-15T09:00:00.000Z', [
            { id: 'checkout', status: 'failed', durationMs: 1000 },
            { id: 'search', status: 'failed', durationMs: 2000 },
          ]),
          run('2026-10-16T09:00:00.000Z', [
            { id: 'checkout', status: 'passed', durationMs: 1000 },
            { id: 'search', status: 'failed', durationMs: 2000 },
          ]),
          run('2026-10-17T09:00:00.000Z', [
            { id: 'checkout', status: 'flaky', durationMs: 600_000 },
          ]),
          // The retry passed and the test's latest outcome is a pass: flaky is about the
          // flip, not about the current state, and `new-failure` needs a current failure.
          run('2026-10-18T09:00:00.000Z', [
            { id: 'checkout', status: 'passed', durationMs: 600_000 },
          ]),
        ]),
      );
      const tags = SmartTaggedTestsSchema.parse(
        await (await withRuns.request(`/api/v1/tests/smart-tags?projectId=${id}`)).json(),
      );
      const byId = new Map(
        tags.tests.map((test) => [test.testId, test.tags.map((tag) => tag.tag).sort()]),
      );
      expect(byId.get('checkout')).toEqual(['flaky', 'slow']);
      expect(byId.get('search')).toEqual(['always-failing', 'new-failure']);

      const rules = SmartTagRulesSchema.parse(
        await (await withRuns.request('/api/v1/tests/smart-tag-rules')).json(),
      );
      expect(rules.flaky.enabled).toBe(true);
      const disabled = { ...rules, flaky: { ...rules.flaky, enabled: false } };
      const put = await withRuns.request('/api/v1/tests/smart-tag-rules', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(disabled),
      });
      expect(put.status).toBe(200);
      const after = SmartTaggedTestsSchema.parse(
        await (await withRuns.request(`/api/v1/tests/smart-tags?projectId=${id}`)).json(),
      );
      expect(
        after.tests
          .find((test) => test.testId === 'checkout')
          ?.tags.some((tag) => tag.tag === 'flaky'),
      ).toBe(false);

      // Another workspace reads the defaults, not ws-1's override.
      const other = SmartTagRulesSchema.parse(
        await (await app(db, storeOf([]), 'ws-2').request('/api/v1/tests/smart-tag-rules')).json(),
      );
      expect(other.flaky.enabled).toBe(true);
    } finally {
      await client.close();
    }
  });

  it('refuses a smart-tag read with no project and a rules write with no body', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const read = await routes.request('/api/v1/tests/smart-tags');
      expect(read.status, await read.clone().text()).toBe(400);
      const put = await routes.request('/api/v1/tests/smart-tag-rules', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      expect(put.status, await put.clone().text()).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('reports a per-test duration regression against its own previous window', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const run = (createdAt: string, entries: Array<{ id: string; durationMs: number }>) => ({
        id: `perf-${createdAt}-${entries[0]?.id ?? 'run'}`,
        projectId: id,
        createdAt,
        startedAt: createdAt,
        outcome: 'passed',
        policyEvaluation: null,
        tests: entries.map((entry) => ({
          id: entry.id,
          stableId: entry.id,
          title: entry.id,
          file: 'a.spec.ts',
          status: 'passed',
          durationMs: entry.durationMs,
        })),
        summary: {
          total: entries.length,
          passed: entries.length,
          failed: 0,
          flaky: 0,
          skipped: 0,
          blocked: 0,
          unknown: 0,
          durationMs: 1000,
        },
      });
      const days = (base: string, entry: { id: string; durationMs: number }) =>
        [7, 8, 9, 10, 11].map((day) =>
          run(`2026-10-${String(day).padStart(2, '0')}T09:00:00.000Z`, [entry]),
        );
      const currentDays = (entry: { id: string; durationMs: number }) =>
        [14, 15, 16, 17, 18].map((day) =>
          run(`2026-10-${String(day).padStart(2, '0')}T09:00:00.000Z`, [entry]),
        );
      const withRuns = app(
        db,
        storeOf([
          ...days('2026-10-05', { id: 'checkout', durationMs: 100 }),
          ...currentDays({ id: 'checkout', durationMs: 1000 }),
          ...currentDays({ id: 'fast', durationMs: 10 }),
        ]),
      );
      const body = TestPerformanceResponseSchema.parse(
        await (await withRuns.request(`/api/v1/tests/performance?projectId=${id}`)).json(),
      );
      const checkout = body.tests.find((test) => test.testId === 'checkout');
      expect(checkout?.p95Ms).toBe(1000);
      expect(checkout?.previousP95Ms).toBe(100);
      expect(checkout?.regression).toBe(true);
      expect(body.tests.find((test) => test.testId === 'fast')?.regression).toBe(false);
      expect((await routes.request('/api/v1/tests/performance')).status).toBe(400);
      expect(
        (await app(db, storeOf([]), 'ws-2').request(`/api/v1/tests/performance?projectId=${id}`))
          .status,
      ).toBe(404);
    } finally {
      await client.close();
    }
  });

  it('counts only API collection recipes and their assertion pass rate', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const run = (
        recipe: string,
        createdAt: string,
        tests: Array<{ id: string; status: string; durationMs: number | null }>,
      ) => ({
        id: `${recipe}-${createdAt}`,
        projectId: id,
        createdAt,
        startedAt: createdAt,
        outcome: 'passed',
        policyEvaluation: null,
        configuration: { recipe },
        tests: tests.map((test) => ({
          id: test.id,
          stableId: test.id,
          title: test.id,
          file: 'api.spec.ts',
          status: test.status,
          durationMs: test.durationMs,
        })),
        summary: {
          total: tests.length,
          passed: tests.filter((test) => test.status === 'passed').length,
          failed: tests.filter((test) => test.status === 'failed').length,
          flaky: 0,
          skipped: 0,
          blocked: 0,
          unknown: 0,
          durationMs: 300,
        },
      });
      const withRuns = app(
        db,
        storeOf([
          run('newman', '2026-10-19T09:00:00.000Z', [
            { id: 'a', status: 'passed', durationMs: 100 },
            { id: 'b', status: 'failed', durationMs: 200 },
          ]),
          run('playwright', '2026-10-19T09:00:00.000Z', [
            { id: 'c', status: 'passed', durationMs: 100 },
          ]),
          run('pact', '2026-10-19T10:00:00.000Z', [
            { id: 'd', status: 'skipped', durationMs: null },
          ]),
        ]),
      );
      const body = ApiQualitySchema.parse(
        await (await withRuns.request(`/api/v1/tests/api-quality?projectId=${id}`)).json(),
      );
      expect(body.collections.map((collection) => collection.recipe)).toEqual(['newman', 'pact']);
      expect(body.collections[0]).toMatchObject({
        runs: 1,
        tests: 2,
        passed: 1,
        failed: 1,
        passRate: 0.5,
      });
      expect(body.collections[1]).toMatchObject({
        recipe: 'pact',
        tests: 1,
        passRate: 0,
        p95Ms: null,
      });
      expect((await routes.request('/api/v1/tests/api-quality')).status).toBe(400);
      expect(
        (await app(db, storeOf([]), 'ws-2').request(`/api/v1/tests/api-quality?projectId=${id}`))
          .status,
      ).toBe(404);
    } finally {
      await client.close();
    }
  });

  it('summarises accessibility findings and counts an expired suppression as open', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      await db.insert(schema.healthFindings).values([
        {
          workspaceId: 'ws-1',
          projectId: id,
          branch: 'main',
          fingerprint: 'f1',
          toolKey: 'axe',
          tool: 'axe-core',
          ruleId: 'image-alt',
          kind: 'violation',
          severity: 'critical',
          dimension: 'accessibility',
          path: 'http://x/index.html',
          message: 'images need alt text',
          state: 'open',
        },
        {
          workspaceId: 'ws-1',
          projectId: id,
          branch: 'main',
          fingerprint: 'f2',
          toolKey: 'axe',
          tool: 'axe-core',
          ruleId: 'image-alt',
          kind: 'violation',
          severity: 'critical',
          dimension: 'accessibility',
          path: 'http://x/index.html',
          message: 'images need alt text',
          state: 'suppressed',
          triageReason: 'old suppression',
          triageExpiresAt: new Date('2026-10-19T00:00:00Z'),
        },
        {
          workspaceId: 'ws-1',
          projectId: id,
          branch: 'main',
          fingerprint: 'f3',
          toolKey: 'axe',
          tool: 'axe-core',
          ruleId: 'label',
          kind: 'violation',
          severity: 'medium',
          dimension: 'accessibility',
          path: 'http://x/form.html',
          message: 'form needs a label',
          state: 'accepted',
          triageReason: 'accepted for now',
          triageExpiresAt: new Date('2027-01-01T00:00:00Z'),
        },
      ]);
      const summary = AccessibilitySummarySchema.parse(
        await (
          await routes.request(`/api/v1/tests/accessibility?projectId=${id}&branch=main`)
        ).json(),
      );
      expect(summary.branch).toBe('main');
      expect(summary.totals.critical).toBe(2);
      expect(summary.totals.medium).toBe(0);
      expect(summary.rows.find((row) => row.ruleId === 'image-alt')).toMatchObject({
        open: 2,
        suppressed: 0,
      });
      expect(summary.rows.find((row) => row.ruleId === 'label')).toMatchObject({
        open: 0,
        accepted: 1,
      });
      const reportResponse = await routes.request(
        `/api/v1/projects/${id}/accessibility-report.json?branch=main`,
      );
      expect(reportResponse.status).toBe(200);
      const report = AccessibilityReportSchema.parse(await reportResponse.json());
      expect(report.verdict).toBe('nonconformant');
      expect(report.rows.find((row) => row.ruleId === 'image-alt')?.criterion).toBe('1.1.1');
      const htmlResponse = await routes.request(
        `/api/v1/projects/${id}/accessibility-report.html?branch=main`,
      );
      expect(htmlResponse.status).toBe(200);
      expect(htmlResponse.headers.get('content-type')).toMatch(/text\/html/u);
      expect(htmlResponse.headers.get('content-security-policy')).toMatch(/default-src 'none'/u);
      expect(await htmlResponse.text()).toContain('WCAG 2.2 AA evidence report');
      expect(
        (
          await app(db, storeOf([]), 'ws-2').request(
            `/api/v1/projects/${id}/accessibility-report.json`,
          )
        ).status,
      ).toBe(404);
      expect((await routes.request('/api/v1/tests/accessibility')).status).toBe(400);
      expect(
        (await app(db, storeOf([]), 'ws-2').request(`/api/v1/tests/accessibility?projectId=${id}`))
          .status,
      ).toBe(404);
    } finally {
      await client.close();
    }
  });

  it('creates, reads, updates and deletes a dashboard, and refuses a duplicate slug', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const created = await post(routes, '/api/v1/dashboards', {
        name: 'Release',
        slug: 'release',
        projectId: id,
        widgets: [
          { id: 'w1', type: 'trend', title: 'Pass rate', metric: 'pass-rate' },
          { id: 'w2', type: 'markdown', title: 'Note', markdown: 'ship it' },
        ],
      });
      expect(created.status).toBe(201);
      const dashboard = (await created.json()) as { id: string; slug: string };
      expect(dashboard.slug).toBe('release');

      const invalid = await post(routes, '/api/v1/dashboards', { name: 'No slug' });
      expect(invalid.status).toBe(400);
      expect((await invalid.json()) as { error: { code: string } }).toMatchObject({
        error: { code: 'INVALID_REQUEST_BODY' },
      });

      const list = (await (await routes.request('/api/v1/dashboards')).json()) as {
        dashboards: Array<{ id: string }>;
      };
      expect(list.dashboards.map((item) => item.id)).toContain(dashboard.id);

      const read = (await (await routes.request(`/api/v1/dashboards/${dashboard.id}`)).json()) as {
        config: { widgets: unknown[] };
      };
      expect(read.config.widgets).toHaveLength(2);

      const patched = await routes.request(`/api/v1/dashboards/${dashboard.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Release 6.0' }),
      });
      expect(patched.status).toBe(200);
      expect(((await patched.json()) as { name: string }).name).toBe('Release 6.0');
      const afterPatch = (await (
        await routes.request(`/api/v1/dashboards/${dashboard.id}`)
      ).json()) as { config: { widgets: unknown[] } };
      expect(afterPatch.config.widgets).toHaveLength(2);

      const duplicate = await post(routes, '/api/v1/dashboards', {
        name: 'Other',
        slug: 'release',
      });
      expect(duplicate.status).toBe(409);

      const foreignProject = await post(routes, '/api/v1/dashboards', {
        name: 'Foreign',
        slug: 'foreign',
        projectId: '00000000-0000-4000-8000-000000000099',
      });
      expect(foreignProject.status).toBe(404);

      expect(
        (await routes.request(`/api/v1/dashboards/${dashboard.id}`, { method: 'DELETE' })).status,
      ).toBe(204);
      expect((await routes.request(`/api/v1/dashboards/${dashboard.id}`)).status).toBe(404);
      expect(
        (await app(db, storeOf([]), 'ws-2').request(`/api/v1/dashboards/${dashboard.id}`)).status,
      ).toBe(404);
    } finally {
      await client.close();
    }
  });

  it('fires an alert once, resolves it, and refuses a foreign rule', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const withRuns = app(
        db,
        storeOf([finished(id, '2026-10-19T09:00:00.000Z', 'passed', 120_000)]),
      );
      const created = await post(withRuns, '/api/v1/alert-rules', {
        projectId: id,
        name: 'below target',
        comparator: 'above',
        threshold: 0,
      });
      expect(created.status).toBe(201);
      const rule = (await created.json()) as { id: string };

      const invalid = await post(withRuns, '/api/v1/alert-rules', { projectId: id });
      expect(invalid.status).toBe(400);
      expect((await invalid.json()) as { error: { code: string } }).toMatchObject({
        error: { code: 'INVALID_REQUEST_BODY' },
      });
      const invalidPatch = await withRuns.request(`/api/v1/alert-rules/${rule.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ comparator: 'sideways' }),
      });
      expect(invalidPatch.status).toBe(400);

      const list = (await (
        await withRuns.request(`/api/v1/alert-rules?projectId=${id}`)
      ).json()) as {
        rules: Array<{ id: string }>;
      };
      expect(list.rules.map((item) => item.id)).toContain(rule.id);

      expect(
        (
          await withRuns.request(`/api/v1/quality/index/snapshot?projectId=${id}`, {
            method: 'POST',
          })
        ).status,
      ).toBe(200);
      const first = (await (
        await withRuns.request(`/api/v1/alert-events?projectId=${id}`)
      ).json()) as { events: Array<{ resolvedAt: string | null }> };
      expect(first.events).toHaveLength(1);
      expect(first.events[0]?.resolvedAt).toBeNull();

      // A re-run on the same day is the same transition, not a second alert.
      await withRuns.request(`/api/v1/quality/index/snapshot?projectId=${id}`, { method: 'POST' });
      const again = (await (
        await withRuns.request(`/api/v1/alert-events?projectId=${id}`)
      ).json()) as { events: unknown[] };
      expect(again.events).toHaveLength(1);

      const raised = await withRuns.request(`/api/v1/alert-rules/${rule.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ threshold: 101 }),
      });
      expect(raised.status).toBe(200);
      await withRuns.request(`/api/v1/quality/index/snapshot?projectId=${id}`, { method: 'POST' });
      const resolved = (await (
        await withRuns.request(`/api/v1/alert-events?projectId=${id}`)
      ).json()) as { events: Array<{ resolvedAt: string | null }> };
      expect(resolved.events[0]?.resolvedAt).not.toBeNull();

      const foreign = await post(withRuns, '/api/v1/alert-rules', {
        projectId: '00000000-0000-4000-8000-000000000099',
        name: 'foreign',
        comparator: 'above',
        threshold: 0,
      });
      expect(foreign.status).toBe(404);
      expect(
        (await routes.request(`/api/v1/alert-rules/${rule.id}`, { method: 'DELETE' })).status,
      ).toBe(204);
      expect((await routes.request('/api/v1/alert-events')).status).toBe(400);
    } finally {
      await client.close();
    }
  });

  it('saves a copilot conversation, its messages, and refuses a foreign one', async () => {
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      for (const id of ['ws-1', 'ws-2']) {
        await db
          .insert(schema.workspaces)
          .values({ id, name: id, configPath: '.', createdAt: new Date() })
          .onConflictDoNothing();
      }
      const created = await post(routes, '/api/v1/conversations', { title: 'Triage' });
      expect(created.status, await created.clone().text()).toBe(201);
      const conversation = (await created.json()) as { id: string };

      const invalid = await post(routes, '/api/v1/conversations', { title: 42 });
      expect(invalid.status).toBe(400);
      expect((await invalid.json()) as { error: { code: string } }).toMatchObject({
        error: { code: 'INVALID_REQUEST_BODY' },
      });
      const invalidMessage = await post(
        routes,
        `/api/v1/conversations/${conversation.id}/messages`,
        { role: 'user' },
      );
      expect(invalidMessage.status).toBe(400);

      const list = (await (await routes.request('/api/v1/conversations')).json()) as {
        conversations: Array<{ id: string; messageCount: number }>;
      };
      expect(list.conversations.find((item) => item.id === conversation.id)?.messageCount).toBe(0);

      expect(
        (
          await post(routes, `/api/v1/conversations/${conversation.id}/messages`, {
            role: 'user',
            content: 'why did checkout fail?',
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await post(routes, `/api/v1/conversations/${conversation.id}/messages`, {
            role: 'assistant',
            content: 'the card element timed out',
          })
        ).status,
      ).toBe(201);
      const detail = (await (
        await routes.request(`/api/v1/conversations/${conversation.id}`)
      ).json()) as { messages: unknown[]; conversation: { messageCount: number } };
      expect(detail.messages).toHaveLength(2);
      expect(detail.conversation.messageCount).toBe(2);

      const [foreign] = await db
        .insert(schema.conversations)
        .values({
          id: 'foreign-conversation',
          workspaceId: 'ws-2',
          title: 'another tenant',
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .returning();
      expect((await routes.request(`/api/v1/conversations/${foreign?.id}`)).status).toBe(404);
      expect(
        (
          await post(routes, `/api/v1/conversations/${foreign?.id}/messages`, {
            role: 'user',
            content: 'no',
          })
        ).status,
      ).toBe(404);

      expect(
        (await routes.request(`/api/v1/conversations/${conversation.id}`, { method: 'DELETE' }))
          .status,
      ).toBe(204);
      expect((await routes.request(`/api/v1/conversations/${conversation.id}`)).status).toBe(404);
      expect(
        (
          await post(routes, `/api/v1/conversations/${conversation.id}/messages`, {
            role: 'user',
            content: 'x',
          })
        ).status,
      ).toBe(404);
    } finally {
      await client.close();
    }
  });

  it('bounds the transition list and says when it was cut', async () => {
    // Every alert evaluation appends a transition, and the reader returned all of them for
    // a project. A project with two years of nightly evaluations paid for the whole history
    // on one page load, with no marker that the list was not the whole list.
    const { client, db } = await migrated();
    try {
      const routes = app(db, storeOf([]));
      const id = await projectIdOf(routes);
      const created = await post(routes, '/api/v1/alert-rules', {
        projectId: id,
        name: 'bounded',
        comparator: 'above',
        threshold: 0,
      });
      expect(created.status).toBe(201);
      const rule = (await created.json()) as { id: string };
      for (const day of ['2026-10-01', '2026-10-02', '2026-10-03']) {
        await db.insert(schema.alertEvents).values({
          workspaceId: 'ws-1',
          projectId: id,
          ruleId: rule.id,
          value: 50,
          firedAt: new Date(`${day}T00:00:00.000Z`),
          resolvedAt: null,
          dedupKey: `bounded-${day}`,
        });
      }
      const bounded = (await (
        await routes.request(`/api/v1/alert-events?projectId=${id}&limit=2`)
      ).json()) as { events: unknown[]; truncated: boolean };
      expect(bounded.events).toHaveLength(2);
      expect(bounded.truncated).toBe(true);
      const all = (await (await routes.request(`/api/v1/alert-events?projectId=${id}`)).json()) as {
        events: unknown[];
        truncated: boolean;
      };
      expect(all.events).toHaveLength(3);
      expect(all.truncated).toBe(false);
      const bad = await routes.request(`/api/v1/alert-events?projectId=${id}&limit=0`);
      expect(bad.status).toBe(400);
    } finally {
      await client.close();
    }
  });
});
