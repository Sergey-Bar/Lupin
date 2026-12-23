import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOOL_RECIPES, recipeById } from './tool-catalog.js';
import { ToolRecipeSchema, imageProblem } from './schemas/tool-recipe.js';

const digest = `node@sha256:${'a'.repeat(64)}`;

/**
 * The catalog's content, recorded. The checks above assert invariants — an id is unique,
 * an image is digest-pinned, a category exists — and none of them notices a mount moved,
 * a timeout halved or an evidence path retargeted. Every literal in a 950-line data file
 * survived mutation because of that, which is the one signal a mutation score exists to
 * give. The golden is the missing assertion: the catalog's rows are the product, so a
 * changed row must fail a test rather than an executor.
 */
const GOLDEN = JSON.parse(
  readFileSync(new URL('./tool-catalog.golden.json', import.meta.url), 'utf8'),
) as unknown[];

describe('the tool recipe catalog', () => {
  it('matches the recorded rows, so a changed image, mount or timeout fails here', () => {
    expect(TOOL_RECIPES.length).toBe(GOLDEN.length);
    expect(TOOL_RECIPES).toEqual(GOLDEN);
  });

  it('parses every row, with unique ids and at least three categories', () => {
    expect(TOOL_RECIPES.length).toBeGreaterThanOrEqual(3);
    expect(new Set(TOOL_RECIPES.map((recipe) => recipe.id)).size).toBe(TOOL_RECIPES.length);
    expect(new Set(TOOL_RECIPES.map((recipe) => recipe.category)).size).toBeGreaterThanOrEqual(3);
  });

  it('expects every executing recipe to pin its image and name its evidence', () => {
    for (const recipe of TOOL_RECIPES.filter((row) => row.support === 'execute')) {
      expect(imageProblem(recipe, false), recipe.id).toBeNull();
      expect(recipe.evidence.trim(), recipe.id).not.toBe('');
    }
  });

  it('refuses a tag outside solo mode and allows it inside', () => {
    const recipe = ToolRecipeSchema.parse({
      id: 'tagged',
      category: 'unit',
      backend: 'container',
      image: 'node:24',
      argv: ['node', '--version'],
      env: [],
      mounts: [],
      reportGlobs: [],
      reportFormat: null,
      timeoutSec: 60,
      network: 'none',
      healthcheck: null,
      support: 'execute',
      evidence: 'test',
    });
    expect(imageProblem(recipe, false)).toMatch(/digest/);
    expect(imageProblem(recipe, true)).toBeNull();
  });

  it('requires a container recipe to have an image, and lets a host recipe have none', () => {
    const base = {
      id: 'hosted',
      category: 'unit',
      backend: 'host',
      image: null,
      argv: ['node', '--version'],
      env: [],
      mounts: [],
      reportGlobs: [],
      reportFormat: null,
      timeoutSec: 60,
      network: 'none',
      healthcheck: null,
      support: 'execute',
      evidence: 'test',
    };
    expect(imageProblem(ToolRecipeSchema.parse(base), false)).toBeNull();
    expect(
      imageProblem(ToolRecipeSchema.parse({ ...base, backend: 'container', image: null }), true),
    ).toMatch(/names no image/);
    expect(imageProblem(ToolRecipeSchema.parse({ ...base, image: digest }), false)).toBeNull();
  });

  it('carries the browser recipes the matrix targets', () => {
    const browser = TOOL_RECIPES.filter((recipe) => recipe.category === 'browser');
    expect(browser.map((recipe) => recipe.id)).toEqual(
      expect.arrayContaining(['playwright', 'cypress']),
    );
    for (const recipe of browser) expect(recipe.reportFormat).not.toBeNull();
  });

  it('catalogues the three mobile recipes as deferred until a device-farm run is recorded', () => {
    const mobile = TOOL_RECIPES.filter((recipe) => recipe.category === 'mobile');
    expect(mobile.map((recipe) => recipe.id)).toEqual(['appium', 'maestro', 'detox']);
    for (const recipe of mobile) {
      expect(recipe.support).toBe('deferred');
      expect(recipe.evidence).toBe('quality.mobile');
    }
    const appium = recipeById('appium');
    expect(appium?.image).toContain('@sha256:');
    expect(appium?.argv).not.toContain('--relaxed-security');
    for (const recipe of mobile) {
      for (const glob of recipe.reportGlobs) {
        expect(recipe.argv.join(' ')).toContain(glob);
      }
    }
  });

  it('finds a recipe by id, and returns undefined for a tool that would need 501', () => {
    expect(recipeById('k6-load')?.category).toBe('performance');
    expect(recipeById('not-a-real-tool')).toBeUndefined();
  });
});
