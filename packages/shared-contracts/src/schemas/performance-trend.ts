import { z } from 'zod/v4';

/**
 * Duration trends (QA OS W5): the read shape the Tests screen uses.
 *
 * Percentiles are measured over the window; a regression compares the test with its own
 * previous window and is `null` when either window carries too few samples to mean anything.
 */
export const TestPerformanceObservationSchema = z.object({
  testId: z.string().min(1),
  title: z.string().min(1).optional(),
  durationMs: z.number().positive(),
  occurredAt: z.iso.datetime({ offset: true }),
});
export type TestPerformanceObservation = z.infer<typeof TestPerformanceObservationSchema>;

export const TestPerformanceSchema = z.object({
  testId: z.string().min(1),
  title: z.string().min(1),
  samples: z.number().int().positive(),
  p50Ms: z.number().nonnegative().nullable(),
  p95Ms: z.number().nonnegative().nullable(),
  p99Ms: z.number().nonnegative().nullable(),
  previousP95Ms: z.number().nonnegative().nullable(),
  changeRatio: z.number().nonnegative().nullable(),
  regression: z.boolean(),
});
export type TestPerformance = z.infer<typeof TestPerformanceSchema>;

export const TestPerformanceResponseSchema = z.object({
  window: z.string().min(1),
  tests: z.array(TestPerformanceSchema),
});
export type TestPerformanceResponse = z.infer<typeof TestPerformanceResponseSchema>;
