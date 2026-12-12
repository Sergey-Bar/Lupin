import { describe, expect, it } from 'vitest';
import {
  TOOL_LIMIT_DEFAULTS,
  ToolRecipeSchema,
  ToolLimitsSchema,
  type ToolRecipe,
} from './tool-recipe.js';

const digest = `node@sha256:${'a'.repeat(64)}`;

function recipe(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'vitest',
    category: 'unit',
    backend: 'container',
    image: digest,
    argv: ['npx', 'vitest', 'run'],
    env: ['CI'],
    mounts: [{ source: 'workspace', target: '/work', readOnly: false }],
    reportGlobs: ['/out/vitest.json'],
    reportFormat: 'vitest-json',
    timeoutSec: 600,
    network: 'none',
    healthcheck: 'npx vitest --version',
    support: 'execute',
    evidence: 'quality.unit',
    ...overrides,
  };
}

describe('the tool recipe schema', () => {
  it('defaults a recipe to a copied workspace and no cache key', () => {
    const parsed = ToolRecipeSchema.parse(recipe());
    expect(parsed.workspace).toBe('copy');
    expect(parsed.cacheKey).toEqual([]);
    expect(parsed.setup).toBeUndefined();
    expect(parsed.suite).toBeUndefined();
    expect(parsed.version).toBeUndefined();
  });

  it('accepts the v2 fields a load recipe needs', () => {
    const parsed = ToolRecipeSchema.parse(
      recipe({
        setup: ['npm', 'ci', '--cache', '/cache/npm'],
        cacheKey: ['package-lock.json', 'package.json'],
        workspace: 'readonly',
        limits: { cpus: 2, memoryMb: 2048, pids: 256 },
        version: '2.4.0',
        suite: ['npx', 'vitest', 'run', '--reporter=json'],
      }),
    );
    expect(parsed.setup).toEqual(['npm', 'ci', '--cache', '/cache/npm']);
    expect(parsed.cacheKey).toEqual(['package-lock.json', 'package.json']);
    expect(parsed.workspace).toBe('readonly');
    expect(parsed.limits).toEqual({ cpus: 2, memoryMb: 2048, pids: 256 });
    expect(parsed.version).toBe('2.4.0');
    expect(parsed.suite).toEqual(['npx', 'vitest', 'run', '--reporter=json']);
  });

  it('accepts an entrypoint override for an image whose default swallows argv', () => {
    const parsed = ToolRecipeSchema.parse(recipe({ entrypoint: 'sh' }));
    expect(parsed.entrypoint).toBe('sh');
  });

  it('refuses a workspace mode it cannot enforce', () => {
    expect(() => ToolRecipeSchema.parse(recipe({ workspace: 'writable' }))).toThrow();
  });

  it('refuses an empty setup argv and a non-positive limit', () => {
    expect(() => ToolRecipeSchema.parse(recipe({ setup: [] }))).toThrow();
    expect(() => ToolRecipeSchema.parse(recipe({ setup: [''] }))).toThrow();
    expect(() => ToolRecipeSchema.parse(recipe({ limits: { cpus: 0 } }))).toThrow();
    expect(() => ToolRecipeSchema.parse(recipe({ limits: { memoryMb: 0 } }))).toThrow();
    expect(() => ToolRecipeSchema.parse(recipe({ limits: { pids: 0 } }))).toThrow();
  });

  it('parses the defaults the executor applies when a recipe sets no limits', () => {
    expect(ToolLimitsSchema.parse({})).toEqual({});
    expect(ToolRecipeSchema.parse(recipe()).limits).toBeUndefined();
    expect(TOOL_LIMIT_DEFAULTS.cpus).toBeGreaterThan(0);
    expect(TOOL_LIMIT_DEFAULTS.memoryMb).toBeGreaterThan(0);
    expect(TOOL_LIMIT_DEFAULTS.pids).toBeGreaterThan(0);
  });

  it('keeps the image and support-level rules intact', () => {
    const parsed: ToolRecipe = ToolRecipeSchema.parse(recipe());
    expect(parsed.support).toBe('execute');
    expect(parsed.image).toBe(digest);
  });
});
