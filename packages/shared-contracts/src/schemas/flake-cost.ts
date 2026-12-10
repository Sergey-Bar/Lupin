import { z } from 'zod/v4';

/**
 * The flake cost of one test, as `packages/reporting/src/flake-cost.ts` computes it.
 *
 * This is the contract half of that calculation, moved here so the persona dashboard can
 * carry the number through one schema. The module keeps the arithmetic; the shape lives
 * here so a second reader cannot invent a different one.
 */
export const OBSERVATION_STATUSES = ['passed', 'failed', 'flaky', 'timed_out', 'skipped'] as const;
export const ObservationStatusSchema = z.enum(OBSERVATION_STATUSES);
export type ObservationStatus = z.infer<typeof ObservationStatusSchema>;

export const FlakeEvidenceSchema = z.object({
  /** `flaky` results: failed, then passed on a retry within one run. */
  retryPasses: z.number().int().nonnegative(),
  /** Commits on which the test both passed and failed decisively. */
  sameCommit: z.number().int().nonnegative(),
  /** Flips between consecutive decisive results on different (or unknown) commits. */
  crossCommitFlips: z.number().int().nonnegative(),
});
export type FlakeEvidence = z.infer<typeof FlakeEvidenceSchema>;

export const FlakeCostSchema = z.object({
  testKey: z.string(),
  title: z.string(),
  observations: z.number().int().nonnegative(),
  /** `(flaky + flips) / observations`, 0–1, to three places. */
  flakyScore: z.number().min(0).max(1),
  flakyResults: z.number().int().nonnegative(),
  flips: z.number().int().nonnegative(),
  evidence: FlakeEvidenceSchema,
  autoEligible: z.boolean(),
  retriesSpent: z.number().int().nonnegative(),
  /** Time spent on attempts beyond the first, in whole milliseconds. */
  wastedMs: z.number().int().nonnegative(),
  blockedRuns: z.number().int().nonnegative(),
  decisiveFailures: z.number().int().nonnegative(),
  decisivePasses: z.number().int().nonnegative(),
});
export type FlakeCost = z.infer<typeof FlakeCostSchema>;
