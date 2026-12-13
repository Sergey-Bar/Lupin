import {
  TOOL_RECIPES,
  type DetectedTool,
  type QaCapability,
  type ToolCategory,
  type ToolRecipe,
  type ToolSupportLevel,
} from '@lupin/shared-contracts';

/**
 * Detected tool ids whose recipe has a different id.
 *
 * The catalogue's id is what a repository proves it uses; a recipe's id is what the runner
 * executes. They are equal wherever a tool has one obvious recipe, and the exceptions are
 * written here rather than guessed by string concatenation.
 */
export const TOOL_RECIPE_IDS: Readonly<Record<string, string>> = {
  k6: 'k6-load',
  zap: 'zap-baseline',
};

/** One recipe the plan will run, and why. */
export interface PlannedStep {
  recipeId: string;
  /** The detected tool that selected it, or `null` for a catalog default. */
  toolId: string | null;
  category: ToolCategory;
  reason: string;
}

/** A tool the plan could not turn into a step, with the honest reason. */
export interface PlanGap {
  toolId: string;
  capability: QaCapability;
  reason: string;
}

export interface RunPlan {
  steps: PlannedStep[];
  gaps: PlanGap[];
  excluded: PlanGap[];
}

export interface PlanOptions {
  /** Recipes this install carries; the catalog when omitted. */
  recipes?: readonly ToolRecipe[];
  /** Only these recipe ids run, whatever was detected. */
  include?: readonly string[];
  /** These tool or recipe ids are named as excluded rather than silently dropped. */
  exclude?: readonly string[];
}

/** The recipe a detected tool would run, when this install carries one. */
export function recipeForTool(
  toolId: string,
  recipes: readonly ToolRecipe[] = TOOL_RECIPES,
): ToolRecipe | undefined {
  const direct = recipes.find((recipe) => recipe.id === toolId);
  if (direct !== undefined) return direct;
  const mapped = TOOL_RECIPE_IDS[toolId];
  return mapped === undefined ? undefined : recipes.find((recipe) => recipe.id === mapped);
}

function supportProblem(recipe: ToolRecipe): string | null {
  const support: ToolSupportLevel = recipe.support;
  return support === 'execute' ? null : `recipe ${recipe.id} is ${support}, not execute`;
}

interface PlanState {
  recipes: readonly ToolRecipe[];
  exclude: ReadonlySet<string>;
  include?: readonly string[];
  steps: PlannedStep[];
  gaps: PlanGap[];
  excluded: PlanGap[];
}

function addStep(
  state: PlanState,
  recipe: ToolRecipe,
  toolId: string | null,
  reason: string,
): void {
  if (state.steps.some((step) => step.recipeId === recipe.id)) return;
  state.steps.push({ recipeId: recipe.id, toolId, category: recipe.category, reason });
}

function excludeGap(state: PlanState, toolId: string, capability: QaCapability): void {
  state.excluded.push({ toolId, capability, reason: 'excluded by the plan' });
}

/** The caller's explicit list: no detection, and every miss named. */
function planIncluded(state: PlanState): void {
  for (const id of state.include ?? []) {
    const recipe = state.recipes.find((candidate) => candidate.id === id);
    if (recipe === undefined) {
      state.excluded.push({
        toolId: id,
        capability: 'unit',
        reason: 'no such recipe in this install',
      });
      continue;
    }
    const problem = supportProblem(recipe);
    if (problem !== null) {
      state.excluded.push({ toolId: id, capability: 'unit', reason: problem });
      continue;
    }
    if (state.exclude.has(id)) {
      excludeGap(state, id, 'unit');
      continue;
    }
    addStep(state, recipe, null, 'requested by the caller');
  }
}

/** One detected tool: selected, a gap, or excluded, never dropped. */
function planDetectedTool(state: PlanState, tool: DetectedTool): void {
  if (state.exclude.has(tool.id)) {
    excludeGap(state, tool.id, tool.capability);
    return;
  }
  const recipe = recipeForTool(tool.id, state.recipes);
  if (recipe === undefined) {
    state.gaps.push({
      toolId: tool.id,
      capability: tool.capability,
      reason: `no recipe for ${tool.id} in this install`,
    });
    return;
  }
  if (state.exclude.has(recipe.id)) {
    excludeGap(state, tool.id, tool.capability);
    return;
  }
  const problem = supportProblem(recipe);
  if (problem !== null) {
    state.gaps.push({ toolId: tool.id, capability: tool.capability, reason: problem });
    return;
  }
  addStep(state, recipe, tool.id, `detected: ${tool.evidence}`);
}

/** Nothing detected: the executable catalog is the sensible default. */
function planCatalogDefault(state: PlanState): void {
  for (const recipe of state.recipes) {
    if (recipe.support !== 'execute') continue;
    if (state.exclude.has(recipe.id)) {
      excludeGap(state, recipe.id, 'unit');
      continue;
    }
    addStep(state, recipe, null, 'catalog default: no tool was detected in this repository');
  }
}

/**
 * Turn what a repository has into what this install can run.
 *
 * The plan is derived from detection and the catalog; it never invents a tool and never
 * drops one silently. A detected tool with no recipe becomes a `gap` naming the reason, and
 * an explicitly excluded tool is named in `excluded`, so "not run" and "not found" stay
 * distinguishable. With nothing detected, the catalog's executable recipes are the sensible
 * default rather than an empty plan.
 */
export function planRun(
  input: { detected: readonly DetectedTool[] },
  options: PlanOptions = {},
): RunPlan {
  const state: PlanState = {
    recipes: options.recipes ?? TOOL_RECIPES,
    exclude: new Set(options.exclude ?? []),
    include: options.include,
    steps: [],
    gaps: [],
    excluded: [],
  };

  if (state.include !== undefined) {
    planIncluded(state);
    return { steps: state.steps, gaps: state.gaps, excluded: state.excluded };
  }
  for (const tool of input.detected) planDetectedTool(state, tool);
  if (input.detected.length === 0 && state.steps.length === 0 && state.gaps.length === 0) {
    planCatalogDefault(state);
  }
  return { steps: state.steps, gaps: state.gaps, excluded: state.excluded };
}
