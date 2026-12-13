import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as schema from '@lupin/db';
import { TEST_HYGIENE_TOOL } from '@lupin/projects';
import { MAX_TEST_HYGIENE_FILE_BYTES } from '@lupin/shared-contracts';
import { migratedDatabase } from '../test-support/migrated-database.js';
import { agentProject } from '../test-support/agent-fixtures.js';
import {
  collectTestHygieneFiles,
  ingestTestHygiene,
  scanLocalTestHygiene,
  type TestHygieneOptions,
} from './test-hygiene-service.js';
import { ingestParsedReport } from './repo-health-service.js';
import { startHealthScan } from './repo-health-service.js';
import { projectRows } from './health-findings.js';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const NOW = new Date('2026-12-11T00:00:00.000Z');
const FOCUSED = "it.only('runs alone', () => {});";
const CI_MASKED = [
  'jobs:',
  '  test:',
  '    steps:',
  '      - run: npm test',
  '        continue-on-error: true',
].join('\n');

async function setup(extra: Partial<typeof schema.projects.$inferInsert> = {}) {
  const { db, close } = await migratedDatabase();
  closers.push(close);
  const projectId = await agentProject(db, {}, extra);
  const base = { db: db as never, workspaceId: 'ws-1', now: () => NOW };
  const options: TestHygieneOptions = {
    ...base,
    ingestParsed: (input, parsed) => ingestParsedReport(base, input, parsed),
  };
  return { db, projectId, options, base };
}

async function checkout(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'test-hygiene-'));
  closers.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'tests'));
  await writeFile(path.join(root, 'tests', 'a.test.ts'), FOCUSED);
  await mkdir(path.join(root, '.github', 'workflows'), { recursive: true });
  await writeFile(path.join(root, '.github', 'workflows', 'ci.yml'), CI_MASKED);
  await mkdir(path.join(root, 'node_modules', 'dep'), { recursive: true });
  await writeFile(path.join(root, 'node_modules', 'dep', 'a.test.ts'), FOCUSED);
  await writeFile(
    path.join(root, 'tests', 'oversized.test.ts'),
    'x'.repeat(MAX_TEST_HYGIENE_FILE_BYTES + 1),
  );
  const outside = await mkdtemp(path.join(tmpdir(), 'test-hygiene-outside-'));
  closers.push(() => rm(outside, { recursive: true, force: true }));
  await writeFile(path.join(outside, 'a.test.ts'), FOCUSED);
  await symlink(outside, path.join(root, 'linked'), 'junction');
  return root;
}

describe('collecting a checkout', () => {
  it('reads test and CI source, skips dependencies and links, and records what it could not read', async () => {
    const root = await checkout();
    const { files, ignored, truncated, unreadable } = await collectTestHygieneFiles(root);
    expect(files.map((file) => file.path).sort()).toEqual([
      '.github/workflows/ci.yml',
      'tests/a.test.ts',
    ]);
    expect(ignored).toBe(1);
    expect(truncated).toBe(true);
    expect(unreadable).toEqual(['tests/oversized.test.ts']);
  });

  it('returns an empty scan for a checkout that cannot be read', async () => {
    const result = await collectTestHygieneFiles(path.join(tmpdir(), 'test-hygiene-missing-root'));
    expect(result).toMatchObject({ files: [], ignored: 0, truncated: false, unreadable: [] });
  });
});

describe('ingesting test hygiene', () => {
  it('stores findings under the built-in tool key and the test-effectiveness dimension', async () => {
    const { db, projectId, options } = await setup();
    const result = await ingestTestHygiene(options, projectId, {
      branch: 'main',
      commit: 'ABCDEF1',
      source: 'ci',
      files: [
        { path: 'tests/a.test.ts', text: FOCUSED },
        { path: '.github/workflows/ci.yml', text: CI_MASKED },
        { path: '../escape.test.ts', text: FOCUSED },
        { path: 'src/index.ts', text: FOCUSED },
      ],
    });
    expect(result).toMatchObject({
      branch: 'main',
      filesScanned: 2,
      ignored: 2,
      truncated: false,
      heuristics: false,
    });
    expect(result.findings.new).toBe(2);
    const rows = await db.select().from(schema.healthFindings);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.toolKey).toBe(TEST_HYGIENE_TOOL);
      expect(row.tool).toBe(TEST_HYGIENE_TOOL);
      expect(row.dimension).toBe('test-effectiveness');
      expect(row.ruleId.startsWith('test-hygiene/')).toBe(true);
    }
    expect(rows.map((row) => row.ruleId).sort()).toEqual([
      'test-hygiene/ci-masked-failure',
      'test-hygiene/focused-test',
    ]);
  });

  it('turns heuristics on only when asked for', async () => {
    const { projectId, options } = await setup();
    const result = await ingestTestHygiene(options, projectId, {
      source: 'ci',
      heuristics: true,
      files: [{ path: 'tests/a.test.ts', text: "it('x', () => { run(); });" }],
    });
    expect(result.heuristics).toBe(true);
    expect(result.findings.new).toBe(1);
  });

  it('does not fix a finding a truncated scan could not see, then fixes it when complete', async () => {
    const { db, projectId, options } = await setup();
    await ingestTestHygiene(options, projectId, {
      source: 'ci',
      files: [{ path: 'tests/a.test.ts', text: FOCUSED }],
    });
    const truncated = await ingestTestHygiene(options, projectId, {
      source: 'ci',
      truncated: true,
      files: [],
    });
    expect(truncated.findings.fixed).toBe(0);
    expect((await db.select().from(schema.healthFindings))[0]?.state).toBe('open');

    const complete = await ingestTestHygiene(options, projectId, { source: 'ci', files: [] });
    expect(complete.findings.fixed).toBe(1);
    expect((await db.select().from(schema.healthFindings))[0]?.state).toBe('fixed');
  });

  it('reports an oversized sent file as unreadable rather than reading a prefix', async () => {
    const { projectId, options } = await setup();
    const result = await ingestTestHygiene(options, projectId, {
      source: 'ci',
      files: [
        {
          path: 'tests/huge.test.ts',
          text: 'x'.repeat(MAX_TEST_HYGIENE_FILE_BYTES + 1),
        },
      ],
    });
    expect(result.truncated).toBe(true);
    expect(result.ignored).toBe(1);
    expect(result.findings.new).toBe(1);
  });
});

describe('the built-in scan of a local checkout', () => {
  it('runs from the health scan and stores the findings', async () => {
    const root = await checkout();
    const { projectId, options, base } = await setup({ repoPath: root });
    const started = await startHealthScan(
      { ...base, testHygieneScan: (id) => scanLocalTestHygiene(options, id) },
      projectId,
    );
    expect(started).toEqual({ runIds: [], scanners: [TEST_HYGIENE_TOOL], notConfigured: [] });
    const rows = await options.db.select().from(schema.healthFindings);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.toolKey === TEST_HYGIENE_TOOL)).toBe(true);
  });

  it('has nothing to scan for a project with no checkout here', async () => {
    const { projectId, options } = await setup({ repositoryUrl: 'https://github.com/o/r' });
    expect(await scanLocalTestHygiene(options, projectId)).toBeNull();
  });
});

describe('workspace isolation', () => {
  it('lists only the caller workspace\u2019s projects', async () => {
    const { base } = await setup();
    expect((await projectRows(base)).map((project) => project.id)).toHaveLength(1);
  });

  it('treats another workspace\u2019s project as not found', async () => {
    const { projectId, options } = await setup();
    const other = { ...options, workspaceId: 'ws-2' };
    await expect(
      ingestTestHygiene(other, projectId, {
        source: 'ci',
        files: [{ path: 'tests/a.test.ts', text: FOCUSED }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
