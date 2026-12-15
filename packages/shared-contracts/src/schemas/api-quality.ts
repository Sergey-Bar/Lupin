import { z } from 'zod/v4';

/**
 * API quality (QA OS W5): one row per collection recipe the runner executed.
 *
 * `passRate` is assertion-level, not run-level: a collection whose every run passed but whose
 * fifth assertion failed is not 100%. `breakingChange` is deliberately absent — the adapters
 * record an assertion failure and not "the provider changed a schema", and inventing that
 * signal here would be a claim no producer made.
 */
export const ApiQualityCollectionSchema = z.object({
  recipe: z.string().min(1),
  runs: z.number().int().nonnegative(),
  tests: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(1),
  p95Ms: z.number().nonnegative().nullable(),
  lastRunAt: z.iso.datetime({ offset: true }).nullable(),
});
export type ApiQualityCollection = z.infer<typeof ApiQualityCollectionSchema>;

export const ApiQualitySchema = z.object({
  window: z.string().min(1),
  collections: z.array(ApiQualityCollectionSchema),
});
export type ApiQuality = z.infer<typeof ApiQualitySchema>;
