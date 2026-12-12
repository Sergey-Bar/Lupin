import { z } from 'zod/v4';
import { TOOL_NETWORK_POLICIES } from './tool-recipe.js';

/**
 * One recorded recipe run (QA OS T0.2).
 *
 * A matrix row's `execute` level is evidence, not a target, and the evidence is a run this
 * install performed: the image digest it ran, the fixture it ran against, the argv, the exit
 * code and the digest of the report it produced. The matrix audit reads these files, and the
 * Docker-gated replay suite re-runs every one and compares the report digest, so a row cannot
 * be raised to `execute` by landing a recipe that has never executed.
 *
 * The report bytes are not stored. The digest is the claim and the replay is the proof; a
 * committed XML report would be a copy of a document the tool owns.
 */

export const RECIPE_RECORDING_STATUSES = ['passed', 'failed', 'infra_failed'] as const;
export type RecipeRecordingStatus = (typeof RECIPE_RECORDING_STATUSES)[number];

const SHA256 = /^[a-f0-9]{64}$/u;

export const RecipeReportRecordingSchema = z.object({
  /** The report, relative to the repository root. */
  file: z.string().min(1),
  sha256: z.string().regex(SHA256),
  bytes: z.number().int().nonnegative(),
});
export type RecipeReportRecording = z.infer<typeof RecipeReportRecordingSchema>;

export const RecipeOutputRecordingSchema = z.object({
  sha256: z.string().regex(SHA256),
  bytes: z.number().int().nonnegative(),
});
export type RecipeOutputRecording = z.infer<typeof RecipeOutputRecordingSchema>;

export const RecipeRecordingSchema = z.object({
  recipeId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/u),
  recordedAt: z.iso.datetime({ offset: true }),
  host: z.object({
    platform: z.enum(['win32', 'linux', 'darwin']),
    arch: z.string().min(1),
    docker: z.string().min(1),
  }),
  /** The image the run actually used; `null` for a host recipe. */
  image: z.string().min(1).nullable(),
  version: z.string().min(1).nullable(),
  /** The fixture the run executed, relative to the repository root. */
  fixture: z.string().min(1),
  argv: z.array(z.string().min(1)).min(1).readonly(),
  network: z.enum(TOOL_NETWORK_POLICIES),
  exitCode: z.number().int().nullable(),
  status: z.enum(RECIPE_RECORDING_STATUSES),
  durationMs: z.number().int().nonnegative(),
  /** The report the recipe promised, when it promises one. */
  report: RecipeReportRecordingSchema.nullable(),
  stdout: RecipeOutputRecordingSchema,
  stderr: RecipeOutputRecordingSchema,
});
export type RecipeRecording = z.infer<typeof RecipeRecordingSchema>;
