import { describe, expect, it } from 'vitest';
import { TOOL_RECIPES, recipeById } from './tool-catalog.js';
import { ToolRecipeSchema, imageProblem } from './schemas/tool-recipe.js';

const digest = `node@sha256:${'a'.repeat(64)}`;

describe('the tool recipe catalog', () => {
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

  it('finds a recipe by id, and returns undefined for a tool that would need 501', () => {
    expect(recipeById('k6-load')?.category).toBe('performance');
    expect(recipeById('not-a-real-tool')).toBeUndefined();
  });
});
