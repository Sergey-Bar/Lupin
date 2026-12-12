import { z } from 'zod/v4';

/**
 * A tool recipe: what the runner needs to run one tool, declared once (plan task 3.3).
 *
 * The executor (task 3.4) reads a recipe and never a tool name: category, image, argv, the
 * environment keys it may pass, the mounts, where the report lands and in which format, the
 * timeout, the network policy and the support level. A tool is added by adding a row, not by
 * adding a branch.
 *
 * The image is nullable because a `host` recipe runs a binary already installed in the runner
 * image (Playwright, for instance). A `container` recipe must name one, and outside solo mode
 * it must be digest-pinned: a tag is a moving target, and a tool run that silently changes
 * version between two runs is not evidence.
 */

export const TOOL_CATEGORIES = [
  'browser',
  'unit',
  'api',
  'performance',
  'security',
  'accessibility',
  'visual',
  'mobile',
  'health',
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const TOOL_BACKENDS = ['host', 'container'] as const;
export type ToolBackend = (typeof TOOL_BACKENDS)[number];

export const TOOL_NETWORK_POLICIES = ['none', 'internal', 'egress-allowlist'] as const;
export type ToolNetworkPolicy = (typeof TOOL_NETWORK_POLICIES)[number];

export const TOOL_MOUNT_SOURCES = ['workspace', 'cache', 'artifacts'] as const;
export type ToolMountSource = (typeof TOOL_MOUNT_SOURCES)[number];

export const TOOL_SUPPORT_LEVELS = [
  'execute',
  'ingest',
  'detect',
  'recommend',
  'deferred',
] as const;
export type ToolSupportLevel = (typeof TOOL_SUPPORT_LEVELS)[number];

export const TOOL_WORKSPACE_MODES = ['copy', 'readonly'] as const;
export type ToolWorkspaceMode = (typeof TOOL_WORKSPACE_MODES)[number];

export const TOOL_LIMIT_DEFAULTS = {
  cpus: 2,
  memoryMb: 2048,
  pids: 256,
} as const;

export const ToolLimitsSchema = z.object({
  cpus: z.number().positive().max(64).optional(),
  memoryMb: z.number().int().positive().max(1_048_576).optional(),
  pids: z.number().int().positive().max(1_000_000).optional(),
});
export type ToolLimits = z.infer<typeof ToolLimitsSchema>;

export const ToolMountSchema = z.object({
  /** What the mount is made from; the executor resolves it to a host path. */
  source: z.enum(TOOL_MOUNT_SOURCES),
  target: z.string().startsWith('/'),
  readOnly: z.boolean(),
});
export type ToolMount = z.infer<typeof ToolMountSchema>;

export const ToolRecipeSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u),
  category: z.enum(TOOL_CATEGORIES),
  backend: z.enum(TOOL_BACKENDS),
  /** `null` only for a host recipe. A container recipe requires one; see `imageProblem`. */
  image: z.string().min(1).nullable(),
  /** A container entrypoint override, for an image whose default would swallow argv. */
  entrypoint: z.string().min(1).optional(),
  argv: z.array(z.string().min(1)).min(1).readonly(),
  /** An optional dependency install, run once per cache key in `egress-allowlist`. */
  setup: z.array(z.string().min(1)).min(1).readonly().optional(),
  /** The lockfiles whose digest names the cache volume; empty means a per-run cache. */
  cacheKey: z.array(z.string().min(1)).readonly().default([]),
  /** A per-job copy by default; `readonly` only when the recipe cannot write the workspace. */
  workspace: z.enum(TOOL_WORKSPACE_MODES).default('copy'),
  /** The container resource limits; the executor applies `TOOL_LIMIT_DEFAULTS` when absent. */
  limits: ToolLimitsSchema.optional(),
  /** The tool version this recipe's report shape was recorded against. */
  version: z.string().min(1).optional(),
  /** A project's own test command, overriding `argv` when the recipe runs a suite. */
  suite: z.array(z.string().min(1)).min(1).readonly().optional(),
  /** The only environment keys the executor may pass. */
  env: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/u)).readonly(),
  mounts: z.array(ToolMountSchema).readonly(),
  /** Where the report lands, relative to the output mount; empty for exit-code-only tools. */
  reportGlobs: z.array(z.string().min(1)).readonly(),
  /** The adapter that reads the report, or `null` for exit-code-only. */
  reportFormat: z.string().min(1).nullable(),
  timeoutSec: z.number().int().min(1).max(86_400),
  network: z.enum(TOOL_NETWORK_POLICIES),
  healthcheck: z.string().min(1).nullable(),
  support: z.enum(TOOL_SUPPORT_LEVELS),
  /** The capability row or ledger row this recipe's evidence is recorded under. */
  evidence: z.string().min(1),
});
export type ToolRecipe = z.infer<typeof ToolRecipeSchema>;

const DIGEST = /@sha256:[a-f0-9]{64}$/u;

/**
 * Why this recipe's image is not acceptable, or `null` when it is.
 *
 * Outside solo mode a container image must be digest-pinned. A tag is refused rather than
 * resolved: resolving it would make the same recipe evidence of a different binary tomorrow.
 * A host recipe has no image requirement because its binary is part of the runner image, which
 * is itself pinned by `runner.oci`.
 *
 * @param recipe the recipe
 * @param solo whether this install is in solo mode
 */
export function imageProblem(recipe: ToolRecipe, solo: boolean): string | null {
  if (recipe.backend === 'host') return null;
  if (recipe.image === null) return `recipe ${recipe.id} runs in a container but names no image`;
  if (!DIGEST.test(recipe.image) && !solo) {
    return `recipe ${recipe.id} must pin its image by digest (@sha256:...) outside solo mode`;
  }
  return null;
}
