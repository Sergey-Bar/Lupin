import { describe, expect, it } from 'vitest';
import { TOOL_RECIPES, type DetectedTool } from '@lupin/shared-contracts';
import { planRun, recipeForTool } from './run-plan.js';

function detected(id: string, capability: DetectedTool['capability'] = 'unit'): DetectedTool {
  return { id, name: id, capability, evidence: `${id} in package.json` };
}

describe('the run plan', () => {
  it('maps a detected tool to the recipe whose id differs', () => {
    expect(recipeForTool('k6')?.id).toBe('k6-load');
    expect(recipeForTool('zap')?.id).toBe('zap-baseline');
    expect(recipeForTool('playwright')?.id).toBe('playwright');
    expect(recipeForTool('vitest')?.id).toBe('vitest');
    expect(recipeForTool('mocha')?.id).toBe('mocha');
    expect(recipeForTool('selenium')?.id).toBe('selenium');
    expect(recipeForTool('webdriverio')).toBeUndefined();
  });

  it('plans the detected tools it can execute, and names the rest as gaps', () => {
    const plan = planRun({
      detected: [
        detected('playwright', 'e2e'),
        detected('k6', 'performance'),
        detected('vitest', 'unit'),
        detected('webdriverio', 'e2e'),
      ],
    });
    expect(plan.steps.map((step) => step.recipeId)).toEqual(['playwright', 'k6-load', 'vitest']);
    expect(plan.gaps).toEqual([
      {
        toolId: 'webdriverio',
        capability: 'e2e',
        reason: 'no recipe for webdriverio in this install',
      },
    ]);
  });

  it('names an excluded tool or recipe instead of silently dropping it', () => {
    const byTool = planRun({ detected: [detected('k6', 'performance')] }, { exclude: ['k6'] });
    expect(byTool.steps).toEqual([]);
    expect(byTool.excluded.map((gap) => gap.toolId)).toEqual(['k6']);

    const byRecipe = planRun(
      { detected: [detected('k6', 'performance')] },
      { exclude: ['k6-load'] },
    );
    expect(byRecipe.steps).toEqual([]);
    expect(byRecipe.excluded.map((gap) => gap.toolId)).toEqual(['k6']);
  });

  it('runs exactly what the caller asks for with include', () => {
    const plan = planRun(
      { detected: [detected('playwright', 'e2e')] },
      { include: ['k6-load', 'zap-baseline'] },
    );
    expect(plan.steps.map((step) => step.recipeId)).toEqual(['k6-load', 'zap-baseline']);
    expect(plan.steps.every((step) => step.toolId === null)).toBe(true);
  });

  it('names an include the install does not carry, and one that is not executable', () => {
    const plan = planRun(
      { detected: [] },
      { include: ['not-a-recipe'], recipes: TOOL_RECIPES.map((recipe) => ({ ...recipe })) },
    );
    expect(plan.steps).toEqual([]);
    expect(plan.excluded[0]?.reason).toMatch(/no such recipe/);

    const deferred = TOOL_RECIPES.map((recipe) =>
      recipe.id === 'playwright' ? { ...recipe, support: 'deferred' as const } : recipe,
    );
    const second = planRun({ detected: [] }, { include: ['playwright'], recipes: deferred });
    expect(second.steps).toEqual([]);
    expect(second.excluded[0]?.reason).toMatch(/deferred, not execute/);
  });

  it('names an included recipe that the same plan also excludes', () => {
    const plan = planRun({ detected: [] }, { include: ['k6-load'], exclude: ['k6-load'] });
    expect(plan.steps).toEqual([]);
    expect(plan.excluded).toEqual([
      { toolId: 'k6-load', capability: 'unit', reason: 'excluded by the plan' },
    ]);
  });

  it('reports a detected tool whose recipe is not executable yet', () => {
    const deferred = TOOL_RECIPES.map((recipe) =>
      recipe.id === 'playwright' ? { ...recipe, support: 'deferred' as const } : recipe,
    );
    const plan = planRun({ detected: [detected('playwright', 'e2e')] }, { recipes: deferred });
    expect(plan.steps).toEqual([]);
    expect(plan.gaps).toEqual([
      {
        toolId: 'playwright',
        capability: 'e2e',
        reason: 'recipe playwright is deferred, not execute',
      },
    ]);
  });

  it('falls back to the executable catalogue when nothing is detected', () => {
    const plan = planRun({ detected: [] });
    const executable = TOOL_RECIPES.filter((recipe) => recipe.support === 'execute');
    expect(plan.steps.map((step) => step.recipeId).sort()).toEqual(
      executable.map((recipe) => recipe.id).sort(),
    );
    expect(plan.steps.every((step) => step.reason.startsWith('catalog default'))).toBe(true);
    expect(plan.gaps).toEqual([]);
  });

  it('names an excluded recipe in the catalog default too', () => {
    const plan = planRun({ detected: [] }, { exclude: ['k6-load'] });
    expect(plan.steps.map((step) => step.recipeId)).not.toContain('k6-load');
    expect(plan.excluded).toEqual([
      { toolId: 'k6-load', capability: 'unit', reason: 'excluded by the plan' },
    ]);
  });

  it('skips a non-executable recipe in the catalog default', () => {
    const deferred = TOOL_RECIPES.map((recipe) =>
      recipe.id === 'playwright' ? { ...recipe, support: 'deferred' as const } : recipe,
    );
    const plan = planRun({ detected: [] }, { recipes: deferred });
    expect(plan.steps.map((step) => step.recipeId)).not.toContain('playwright');
    expect(plan.steps.length).toBeGreaterThan(0);
  });

  it('plans one step per recipe however many detections point at it', () => {
    const plan = planRun({
      detected: [detected('k6', 'performance'), detected('k6', 'performance')],
    });
    expect(plan.steps).toHaveLength(1);
  });
});
