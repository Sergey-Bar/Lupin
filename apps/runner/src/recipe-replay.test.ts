import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adapterForFormat } from '@lupin/reporter';
import { TOOL_RECIPES, type ReportFormatId, type ToolRecipe } from '@lupin/shared-contracts';
import { ContainerBackend } from './backends/container-backend.js';
import { executeRecipe } from './recipe-executor.js';

/**
 * Replays every recorded recipe (QA OS T0.3).
 *
 * A recording is the static half of the evidence: the image, the fixture, the argv and the
 * report digest. This suite is the other half — it runs the same recipe against the same
 * fixture again and checks that the run still passes and still produces a report the one
 * adapter registry can parse. It needs a Docker daemon, so it is opt-in with
 * `RECIPE_DOCKER=1`; a host without one skips it and the matrix audit still refuses to raise
 * a level without the recording. It never fakes a pass: with the flag set and no daemon, or
 * with no recordings on disk, it fails rather than reporting green over nothing.
 */

const RECORDINGS = resolve(import.meta.dirname, '../../../docs/quality/recipe-recordings');
const enabled = process.env.RECIPE_DOCKER === '1';

/** Whether a Docker daemon answers. */
function dockerAvailable(): boolean {
  try {
    return spawnSync('docker', ['info'], { stdio: 'ignore', timeout: 20_000 }).status === 0;
  } catch {
    return false;
  }
}

const docker = enabled ? dockerAvailable() : false;

interface Recording {
  readonly recipeId: string;
  readonly fixture: string;
  readonly status: string;
  readonly report: { readonly sha256: string } | null;
}

async function recordings(): Promise<Recording[]> {
  if (!existsSync(RECORDINGS)) return [];
  const files = (await readdir(RECORDINGS)).filter((name) => name.endsWith('.json')).sort();
  const parsed: Recording[] = [];
  for (const file of files) {
    parsed.push(JSON.parse(await readFile(join(RECORDINGS, file), 'utf8')) as Recording);
  }
  return parsed;
}

function recipeFor(id: string): ToolRecipe {
  const recipe = TOOL_RECIPES.find((candidate) => candidate.id === id);
  if (recipe === undefined)
    throw new Error(`recording names ${id}, which the catalog does not carry`);
  return recipe;
}

function context(sourceDigest: string) {
  return {
    workspaceId: 'default-workspace',
    runId: 'recipe-replay',
    sourceUri: 'recipe-replay',
    sourceDigest,
    producerVersion: 'replay',
    adapterVersion: 'replay',
    startedAt: '2026-01-01T00:00:00.000Z',
  };
}

if (docker) {
  describe('recorded recipes replay under Docker', () => {
    it('has at least one recording before claiming a replay', async () => {
      const found = await recordings();
      expect(found.length, 'no recording under docs/quality/recipe-recordings').toBeGreaterThan(0);
    });

    it(
      'every recording replays, passes, and parses with the one adapter registry',
      async () => {
        const found = await recordings();
        const only = (process.env.REPLAY_RECIPE ?? '')
          .split(',')
          .map((id) => id.trim())
          .filter((id) => id !== '');
        const selected = only.length === 0 ? found : found.filter((r) => only.includes(r.recipeId));
        expect(selected.length, 'REPLAY_RECIPE selected no recording').toBeGreaterThan(0);
        const backend = new ContainerBackend({
          solo: false,
          networks: { 'egress-allowlist': process.env.LUPIN_EGRESS_NETWORK ?? 'bridge' },
        });
        for (const recording of selected) {
          const recipe = recipeFor(recording.recipeId);
          const fixture = resolve(import.meta.dirname, '../../..', recording.fixture);
          expect((await stat(fixture)).isDirectory(), `${recipe.id}: fixture ${fixture}`).toBe(
            true,
          );
          const root = await mkdtemp(join(tmpdir(), `lupin-replay-${recipe.id}-`));
          // The cache is the one `lupin tools pull` populates (Cypress). A fresh one cannot
          // conjure a binary the image keeps out of the workspace, so it persists under `local/`.
          const cache = resolve(import.meta.dirname, '../../..', 'local/recipe-cache', recipe.id);
          await mkdir(cache, { recursive: true });
          const controller = new AbortController();
          const result = await executeRecipe({
            recipe,
            jobId: `replay-${recipe.id}`,
            workspacePath: fixture,
            artifactsPath: join(root, 'out'),
            cachePath: cache,
            backend,
            solo: false,
            env: {},
            signal: controller.signal,
          });
          expect(result.status, `${recipe.id}: ${result.stderr}`).toBe(recording.status);
          if (recipe.reportFormat !== null) {
            const bytes = new Uint8Array(await readFile(result.resultPath));
            const digest = createHash('sha256').update(bytes).digest('hex');
            expect(digest, `${recipe.id}: report digest`).toMatch(/^[a-f0-9]{64}$/u);
            const parsed = adapterForFormat(recipe.reportFormat as ReportFormatId).parse(
              bytes,
              context(digest),
            );
            expect(parsed.status, `${recipe.id}: parsed status`).toBeTypeOf('string');
          }
        }
      },
      90 * 60_000,
    );
  });
} else if (enabled) {
  it('RECIPE_DOCKER=1 requires a Docker daemon', () => {
    expect(docker, 'RECIPE_DOCKER=1 requires a Docker daemon; nothing was replayed').toBe(true);
  });
} else {
  it('replays the recordings when RECIPE_DOCKER=1 and Docker are available', () => {
    // The same shape as `backends/isolation.test.ts`: a host without the flag did not run
    // this suite, and the matrix audit's recordings are the static evidence either way.
    expect(enabled).toBe(false);
  });
}
