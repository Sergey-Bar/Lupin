import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ToolRecipeSchema, TOOL_RECIPES } from '@lupin/shared-contracts';
import type { BackendRunRequest, ExecutionBackend } from './backends/backend.js';
import { RunnerConfigurationError } from './execution.js';
import { executeRecipe } from './recipe-executor.js';

const K6 = {
  id: 'k6-load',
  category: 'performance',
  backend: 'container',
  image: 'grafana/k6:2.4.0@sha256:' + 'a'.repeat(64),
  argv: ['run', '/work/script.js'],
  env: ['K6_VUS', 'K6_DURATION'],
  mounts: [
    { source: 'workspace', target: '/work', readOnly: true },
    { source: 'artifacts', target: '/out', readOnly: false },
  ],
  reportGlobs: ['/out/k6.json'],
  reportFormat: 'k6-json',
  timeoutSec: 60,
  network: 'egress-allowlist',
  healthcheck: 'k6 version',
  support: 'execute',
  evidence: 'tool.k6',
} as const;

const ALPINE = {
  id: 'alpine-smoke',
  category: 'health',
  backend: 'container',
  image: 'alpine@sha256:' + 'b'.repeat(64),
  argv: ['sh', '-c', 'echo ok'],
  env: [],
  mounts: [],
  reportGlobs: [],
  reportFormat: null,
  timeoutSec: 30,
  network: 'none',
  healthcheck: null,
  support: 'execute',
  evidence: 'runner.job-isolation',
} as const;

function paths(): { workspace: string; artifacts: string } {
  return {
    workspace: mkdtempSync(join(tmpdir(), 'lupin-recipe-work-')),
    artifacts: mkdtempSync(join(tmpdir(), 'lupin-recipe-out-')),
  };
}

function backend(
  exitCode: number,
  onRun?: (request: BackendRunRequest) => void,
): ExecutionBackend & { run: ReturnType<typeof vi.fn> } {
  return {
    name: 'container',
    capabilities: { isolation: 'container', platforms: ['linux'], network: false },
    run: vi.fn(async (request: BackendRunRequest) => {
      onRun?.(request);
      return { exitCode, stdout: 'out', stderr: 'err' };
    }),
  } as ExecutionBackend & { run: ReturnType<typeof vi.fn> };
}

describe('the recipe executor', () => {
  it('runs the recipe argv, image and mounts, and maps only the allowlisted env', async () => {
    const { workspace, artifacts } = paths();
    let seen: BackendRunRequest | undefined;
    const fake = backend(0, (request) => {
      seen = request;
      writeFileSync(join(artifacts, 'k6.json'), '{}');
    });
    const result = await executeRecipe({
      recipe: ToolRecipeSchema.parse(K6),
      jobId: 'job-1',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: fake,
      solo: false,
      env: { K6_VUS: '2', SECRET: 'nope' },
      signal: new AbortController().signal,
    });

    expect(seen?.argv).toEqual(['run', '/work/script.js']);
    expect(seen?.image).toBe(K6.image);
    expect(seen?.env).toEqual({ K6_VUS: '2' });
    expect(seen?.mounts).toEqual([
      { source: workspace, target: '/work', readOnly: true },
      { source: artifacts, target: '/out', readOnly: false },
    ]);
    expect(result.status).toBe('passed');
    expect(result.resultPath).toBe(join(artifacts, 'k6.json'));
    expect(result.artifacts.some((artifact) => artifact.kind === 'k6-json')).toBe(true);
  });

  it('reports a non-zero exit as a failed run', async () => {
    const { workspace, artifacts } = paths();
    const fake = backend(1, () => writeFileSync(join(artifacts, 'k6.json'), '{}'));
    const result = await executeRecipe({
      recipe: ToolRecipeSchema.parse(K6),
      jobId: 'job-2',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    expect(result.status).toBe('failed');
  });

  it('calls a missing declared report infrastructure failure, not a pass', async () => {
    const { workspace, artifacts } = paths();
    const result = await executeRecipe({
      recipe: ToolRecipeSchema.parse(K6),
      jobId: 'job-3',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: backend(0),
      solo: false,
      signal: new AbortController().signal,
    });
    expect(result.status).toBe('infra_failed');
    expect(result.error?.message).toMatch(/produced no report/);
  });

  it('runs an exit-code recipe without inventing tests', async () => {
    const { workspace, artifacts } = paths();
    const result = await executeRecipe({
      recipe: ToolRecipeSchema.parse(ALPINE),
      jobId: 'job-4',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: backend(0),
      solo: false,
      signal: new AbortController().signal,
    });
    expect(result.status).toBe('passed');
    expect(result.resultPath).toBe('');
    expect(result.artifacts.some((artifact) => artifact.kind === 'k6-json')).toBe(false);
  });

  it('covers a third category with the catalog ZAP recipe', async () => {
    const recipe = TOOL_RECIPES.find((row) => row.id === 'zap-baseline');
    expect(recipe).toBeDefined();
    const { workspace, artifacts } = paths();
    const fake = backend(0, () => writeFileSync(join(artifacts, 'zap.xml'), '<OWASPZAPReport/>'));
    const result = await executeRecipe({
      recipe: recipe as NonNullable<typeof recipe>,
      jobId: 'job-6',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    expect(result.status).toBe('passed');
    expect(result.artifacts.some((artifact) => artifact.kind === 'zap-xml')).toBe(true);
  });

  it('refuses a tagged image outside solo before running anything', async () => {
    const { workspace, artifacts } = paths();
    const fake = backend(0);
    await expect(
      executeRecipe({
        recipe: ToolRecipeSchema.parse({ ...K6, image: 'grafana/k6:2.4.0' }),
        jobId: 'job-5',
        workspacePath: workspace,
        artifactsPath: artifacts,
        backend: fake,
        solo: false,
        signal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(RunnerConfigurationError);
    expect(fake.run).not.toHaveBeenCalled();
  });
});
