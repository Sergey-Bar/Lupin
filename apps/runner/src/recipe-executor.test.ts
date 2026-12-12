import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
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
    expect(seen?.network).toBe('egress-allowlist');
    expect(seen?.workspaceMode).toBe('copy');
    expect(seen?.limits).toEqual({ cpus: 2, memoryMb: 2048, pids: 256 });
    expect(seen?.mounts?.[0]).toMatchObject({ target: '/work', readOnly: false });
    expect(seen?.mounts?.[0]?.source).not.toBe(workspace);
    expect(seen?.mounts?.[0]?.source).toBe(result.workspacePath);
    expect(seen?.mounts?.[1]).toEqual({ source: artifacts, target: '/out', readOnly: false });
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

  it('copies the workspace by default, so a tool cannot mutate the checkout', async () => {
    const { workspace, artifacts } = paths();
    let copy: string | undefined;
    const result = await executeRecipe({
      recipe: ToolRecipeSchema.parse(K6),
      jobId: 'job-copy',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: backend(0, (request) => {
        copy = request.mounts[0]?.source;
        if (copy !== undefined) writeFileSync(join(copy, 'mutated'), 'x');
        writeFileSync(join(artifacts, 'k6.json'), '{}');
      }),
      solo: false,
      signal: new AbortController().signal,
    });
    expect(copy).toBeDefined();
    expect(copy).not.toBe(workspace);
    expect(result.workspacePath).toBe(copy);
    expect(existsSync(join(workspace, 'mutated'))).toBe(false);
    expect(existsSync(join(result.workspacePath, 'mutated'))).toBe(true);
  });

  it('mounts the original workspace read-only when the recipe says so', async () => {
    const { workspace, artifacts } = paths();
    let seen: BackendRunRequest | undefined;
    const result = await executeRecipe({
      recipe: ToolRecipeSchema.parse({ ...K6, workspace: 'readonly' }),
      jobId: 'job-readonly',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: backend(0, (request) => {
        seen = request;
        writeFileSync(join(artifacts, 'k6.json'), '{}');
      }),
      solo: false,
      signal: new AbortController().signal,
    });
    expect(seen?.workspaceMode).toBe('readonly');
    expect(seen?.mounts[0]).toEqual({ source: workspace, target: '/work', readOnly: true });
    expect(result.workspacePath).toBe(workspace);
  });

  it('runs setup once per cache key and skips it on the next run', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'lupin-setup-work-'));
    const artifacts = mkdtempSync(join(tmpdir(), 'lupin-setup-out-'));
    const cache = mkdtempSync(join(tmpdir(), 'lupin-setup-cache-'));
    writeFileSync(join(workspace, 'package-lock.json'), '{"lockfileVersion":3}');
    const recipe = ToolRecipeSchema.parse({
      ...K6,
      setup: ['npm', 'ci', '--cache', '/cache/npm'],
      cacheKey: ['package-lock.json'],
      mounts: [
        { source: 'workspace', target: '/work', readOnly: true },
        { source: 'cache', target: '/cache', readOnly: false },
        { source: 'artifacts', target: '/out', readOnly: false },
      ],
    });
    const calls: BackendRunRequest[] = [];
    const fake: ExecutionBackend = {
      name: 'container',
      capabilities: { isolation: 'container', platforms: ['linux'], network: true },
      run: vi.fn(async (request: BackendRunRequest) => {
        calls.push(request);
        if (request.argv[0] === 'npm') return { exitCode: 0, stdout: 'setup', stderr: '' };
        writeFileSync(join(artifacts, 'k6.json'), '{}');
        return { exitCode: 0, stdout: 'run', stderr: '' };
      }),
    };

    const first = await executeRecipe({
      recipe,
      jobId: 'job-setup-1',
      workspacePath: workspace,
      artifactsPath: artifacts,
      cachePath: cache,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    expect(first.status).toBe('passed');
    expect(calls).toHaveLength(2);
    expect(calls[0]?.argv).toEqual(['npm', 'ci', '--cache', '/cache/npm']);
    expect(calls[0]?.network).toBe('egress-allowlist');
    expect(calls[0]?.workspaceMode).toBe('readonly');
    expect(calls[0]?.mounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: '/work', readOnly: true }),
        expect.objectContaining({ source: cache, target: '/cache', readOnly: false }),
      ]),
    );
    expect(calls[1]?.argv).toEqual(['run', '/work/script.js']);
    expect(existsSync(cache)).toBe(true);

    calls.length = 0;
    const second = await executeRecipe({
      recipe,
      jobId: 'job-setup-2',
      workspacePath: workspace,
      artifactsPath: artifacts,
      cachePath: cache,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    expect(second.status).toBe('passed');
    expect(calls.map((call) => call.argv)).toEqual([['run', '/work/script.js']]);

    writeFileSync(join(workspace, 'package-lock.json'), '{"lockfileVersion":4}');
    calls.length = 0;
    const third = await executeRecipe({
      recipe,
      jobId: 'job-setup-3',
      workspacePath: workspace,
      artifactsPath: artifacts,
      cachePath: cache,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    expect(third.status).toBe('passed');
    expect(calls.map((call) => call.argv)).toEqual([
      ['npm', 'ci', '--cache', '/cache/npm'],
      ['run', '/work/script.js'],
    ]);
  });

  it('reports a failed setup as infrastructure failure without running the tool', async () => {
    const { workspace, artifacts } = paths();
    const cache = mkdtempSync(join(tmpdir(), 'lupin-setup-cache-'));
    const calls: string[][] = [];
    const fake: ExecutionBackend = {
      name: 'container',
      capabilities: { isolation: 'container', platforms: ['linux'], network: true },
      run: vi.fn(async (request: BackendRunRequest) => {
        calls.push([...request.argv]);
        return { exitCode: 1, stdout: '', stderr: 'setup failed' };
      }),
    };
    const result = await executeRecipe({
      recipe: ToolRecipeSchema.parse({ ...K6, setup: ['npm', 'ci'] }),
      jobId: 'job-setup-fail',
      workspacePath: workspace,
      artifactsPath: artifacts,
      cachePath: cache,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    expect(result.status).toBe('infra_failed');
    expect(result.error?.message).toMatch(/setup/);
    expect(calls).toEqual([['npm', 'ci']]);
  });

  it('refuses a setup with no cache path and a setup on the host backend', async () => {
    const { workspace, artifacts } = paths();
    await expect(
      executeRecipe({
        recipe: ToolRecipeSchema.parse({ ...K6, setup: ['npm', 'ci'] }),
        jobId: 'job-setup-nocache',
        workspacePath: workspace,
        artifactsPath: artifacts,
        backend: backend(0),
        solo: false,
        signal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(RunnerConfigurationError);
    await expect(
      executeRecipe({
        recipe: ToolRecipeSchema.parse({
          ...ALPINE,
          backend: 'host',
          image: null,
          setup: ['true'],
        }),
        jobId: 'job-setup-host',
        workspacePath: workspace,
        artifactsPath: artifacts,
        cachePath: mkdtempSync(join(tmpdir(), 'lupin-setup-cache-')),
        backend: backend(0),
        solo: false,
        signal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(RunnerConfigurationError);
  });

  it('uses the project override, then the recipe suite, then the recipe argv', async () => {
    const { workspace, artifacts } = paths();
    const seen: string[][] = [];
    const fake = backend(0, (request) => {
      seen.push([...request.argv]);
    });
    const recipe = ToolRecipeSchema.parse({ ...ALPINE, suite: ['recipe', 'suite'] });
    await executeRecipe({
      recipe,
      jobId: 'job-suite-1',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: fake,
      solo: false,
      suite: ['project', 'suite'],
      signal: new AbortController().signal,
    });
    await executeRecipe({
      recipe,
      jobId: 'job-suite-2',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    expect(seen).toEqual([
      ['project', 'suite'],
      ['recipe', 'suite'],
    ]);

    const plain: string[][] = [];
    await executeRecipe({
      recipe: ToolRecipeSchema.parse(ALPINE),
      jobId: 'job-suite-3',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: backend(0, (request) => {
        plain.push([...request.argv]);
      }),
      solo: false,
      signal: new AbortController().signal,
    });
    expect(plain).toEqual([['sh', '-c', 'echo ok']]);
  });

  it('passes the recipe limits, or the plan defaults when it names none', async () => {
    const { workspace, artifacts } = paths();
    const seen: Array<BackendRunRequest['limits']> = [];
    const fake = backend(0, (request) => {
      seen.push(request.limits);
    });
    await executeRecipe({
      recipe: ToolRecipeSchema.parse({ ...ALPINE, limits: { cpus: 1, memoryMb: 256, pids: 64 } }),
      jobId: 'job-limits-1',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    await executeRecipe({
      recipe: ToolRecipeSchema.parse(ALPINE),
      jobId: 'job-limits-2',
      workspacePath: workspace,
      artifactsPath: artifacts,
      backend: fake,
      solo: false,
      signal: new AbortController().signal,
    });
    expect(seen).toEqual([
      { cpus: 1, memoryMb: 256, pids: 64 },
      { cpus: 2, memoryMb: 2048, pids: 256 },
    ]);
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
