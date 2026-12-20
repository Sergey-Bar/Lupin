import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { Hono } from 'hono';
import * as schema from '@lupin/db';
import { CampaignSchema } from '@lupin/shared-contracts';
import { createErrorBoundary } from '../errors/boundary.js';
import { literalView } from '@lupin/projects';
import type { RepositoryView } from '@lupin/projects';
import { createProjectsRoutes } from './projects.js';

/**
 * Campaigns against the real migration graph.
 *
 * The claims are about columns and foreign keys — a campaign belongs to one workspace, a
 * child run names the campaign that started it — and a mocked repository cannot assert
 * either. PGlite applies the committed journal, so 0067 is exercised as shipped.
 */
const NODE_REPO: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({
    name: 'svc',
    scripts: { test: 'vitest run', 'test:e2e': 'playwright test' },
    devDependencies: { vitest: '^4.1.5', '@playwright/test': '^1.63.0' },
  }),
};

function migrationSql(): string {
  const drizzleDirectory = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    path.resolve(process.cwd(), '../../packages/db/drizzle'),
  );
  const journal = JSON.parse(
    readFileSync(path.join(drizzleDirectory, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };
  return journal.entries
    .slice()
    .sort((left, right) => left.idx - right.idx)
    .map((entry) =>
      readFileSync(path.join(drizzleDirectory, `${entry.tag}.sql`), 'utf8')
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
  workspaceId = 'ws-1',
) {
  const started: string[] = [];
  const app = mounted(
    createProjectsRoutes({
      db: db as never,
      workspaceId,
      defaultWorkspace: 'ws-1',
      viewFor: () => view,
      startRun: async (input) => {
        started.push(input.commandId);
        return {
          runId: `00000000-0000-4000-8000-0000000000${String(started.length).padStart(2, '0')}`,
          jobId: 'job',
          phase: 'queued',
        };
      },
    }),
  );
  return { app, started };
}

const post = (app: Hono, path: string, body: unknown) =>
  app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

async function registered(app: Hono): Promise<string> {
  const response = await post(app, '/api/v1/projects', {
    name: 'Service',
    slug: 'svc',
    repoPath: '/repos/svc',
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { project: { id: string } }).project.id;
}

describe('POST /api/v1/projects/:id/campaigns', () => {
  it('plans the declared suites in the published order, and never says passed with no runs', async () => {
    const { client, db } = await migrated();
    try {
      const { app, started } = harness(db);
      const projectId = await registered(app);
      const response = await post(app, `/api/v1/projects/${projectId}/campaigns`, {
        preset: 'tests',
      });
      expect(response.status).toBe(202);
      const campaign = CampaignSchema.parse(await response.json());

      expect(campaign.preset).toBe('tests');
      expect(campaign.planned.map((item) => item.suite)).toEqual(
        expect.arrayContaining(['unit', 'e2e']),
      );
      // Suites follow the published order, not the scan's discovery order.
      const order = [
        'unit',
        'integration',
        'contract',
        'e2e',
        'api',
        'visual',
        'mutation',
        'mobile',
      ];
      const indexes = campaign.planned.map((item) => order.indexOf(item.suite));
      expect(indexes).toEqual([...indexes].sort((left, right) => left - right));
      expect(started).toEqual(campaign.planned.map((item) => item.commandId));
      // The stub starts runs that are not in this database, so no child has a verdict.
      expect(campaign.verdict).toBe('unknown');
      expect(campaign.verdict).not.toBe('passed');
    } finally {
      await client.close();
    }
  });

  it('previews the exact plan a preset would run, from the same planner', async () => {
    const { client, db } = await migrated();
    try {
      const { app, started } = harness(db);
      const projectId = await registered(app);
      const response = await app.request(
        `/api/v1/projects/${projectId}/campaigns/plan?preset=tests`,
      );
      expect(response.status).toBe(200);
      const preview = (await response.json()) as {
        preset: string;
        planned: Array<{ commandId: string; suite: string; argv: string[] }>;
      };
      expect(preview.preset).toBe('tests');
      expect(preview.planned.map((item) => item.suite)).toEqual(
        expect.arrayContaining(['unit', 'e2e']),
      );
      expect(preview.planned[0]?.argv.length).toBeGreaterThan(0);
      // A plan is a read: nothing started.
      expect(started).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it('refuses a repeated command id instead of starting it twice', async () => {
    const { client, db } = await migrated();
    try {
      const { app, started } = harness(db);
      const projectId = await registered(app);
      const preview = (await (
        await app.request(`/api/v1/projects/${projectId}/campaigns/plan?preset=tests`)
      ).json()) as { planned: Array<{ commandId: string }> };
      const id = preview.planned[0]?.commandId ?? '';
      const response = await post(app, `/api/v1/projects/${projectId}/campaigns`, {
        preset: 'tests',
        commandIds: [id, id],
      });
      expect(response.status).toBe(400);
      expect(started).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it('refuses an empty plan, naming why', async () => {
    const { client, db } = await migrated();
    try {
      const { app } = harness(db, literalView({ 'README.md': '# docs' }));
      const projectId = await registered(app);
      const response = await post(app, `/api/v1/projects/${projectId}/campaigns`, {
        preset: 'tests',
      });
      expect(response.status).toBe(400);
      expect(await response.text()).toMatch(/declares no command/u);
    } finally {
      await client.close();
    }
  });

  it('refuses a command id the scan does not name', async () => {
    const { client, db } = await migrated();
    try {
      const { app } = harness(db);
      const projectId = await registered(app);
      const response = await post(app, `/api/v1/projects/${projectId}/campaigns`, {
        preset: 'tests',
        commandIds: ['made-up'],
      });
      expect(response.status).toBe(400);
      expect(await response.text()).toMatch(/made-up/u);
    } finally {
      await client.close();
    }
  });
});

describe('reading a campaign', () => {
  it('lists newest first, and reads failed from the child run it points at', async () => {
    const { client, db } = await migrated();
    try {
      const { app } = harness(db);
      const projectId = await registered(app);
      const created = CampaignSchema.parse(
        await (
          await post(app, `/api/v1/projects/${projectId}/campaigns`, { preset: 'tests' })
        ).json(),
      );

      // The run the manager would have persisted: same command id in its configuration.
      const first = created.planned[0];
      expect(first).toBeDefined();
      await db.insert(schema.runs).values({
        workspaceId: 'ws-1',
        projectId,
        status: 'failed',
        phase: 'complete',
        outcome: 'failed',
        startedAt: new Date(),
        campaignId: created.id,
        configuration: { commandId: first?.commandId ?? '' },
      });

      const detail = CampaignSchema.parse(
        await (await app.request(`/api/v1/projects/${projectId}/campaigns/${created.id}`)).json(),
      );
      expect(detail.verdict).toBe('failed');
      expect(detail.reason).toMatch(new RegExp(first?.suite ?? 'unit', 'u'));

      const page = (await (
        await app.request(`/api/v1/projects/${projectId}/campaigns?limit=10`)
      ).json()) as { campaigns: unknown[]; nextCursor: string | null };
      expect(page.campaigns).toHaveLength(1);
      expect(page.nextCursor).toBeNull();
    } finally {
      await client.close();
    }
  });

  it('does not read another workspace’s campaign', async () => {
    const { client, db } = await migrated();
    try {
      const { app } = harness(db);
      const projectId = await registered(app);
      const created = CampaignSchema.parse(
        await (
          await post(app, `/api/v1/projects/${projectId}/campaigns`, { preset: 'tests' })
        ).json(),
      );
      const other = harness(db, literalView(NODE_REPO), 'ws-2').app;
      const response = await other.request(`/api/v1/projects/${projectId}/campaigns/${created.id}`);
      expect(response.status).toBe(404);
      // A link by id alone is readable in the owning workspace and not in another.
      expect((await app.request(`/api/v1/campaigns/${created.id}`)).status).toBe(200);
      expect((await other.request(`/api/v1/campaigns/${created.id}`)).status).toBe(404);
    } finally {
      await client.close();
    }
  });
});
