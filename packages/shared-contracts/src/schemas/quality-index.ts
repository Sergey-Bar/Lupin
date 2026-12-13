import { z } from 'zod/v4';

/**
 * The Quality Index contract: six dimensions, their readings, the drivers and the composite.
 *
 * The **model** lives in `@lupin/reporting` (`quality-index.ts`), which owns the metric table
 * and the arithmetic; this file is the shape the API serialises. A dimension is never omitted
 * from `dimensions` — an unmeasured one is present with `score: null` and `status: 'unknown'`,
 * because a page that drops what it could not measure tells a person the index is better than
 * it is.
 */

export const QUALITY_DIMENSION_IDS = [
  'stability',
  'speed',
  'confidence',
  'security',
  'cleanliness',
  'delivery',
] as const;
export type QualityDimensionId = (typeof QUALITY_DIMENSION_IDS)[number];

export const QUALITY_READING_UNITS = ['percent', 'seconds', 'count', 'score', 'per-day'] as const;
export type QualityReadingUnit = (typeof QUALITY_READING_UNITS)[number];

export const QUALITY_READING_DIRECTIONS = ['higher-is-better', 'lower-is-better'] as const;
export type QualityReadingDirection = (typeof QUALITY_READING_DIRECTIONS)[number];

export const QualityReadingViewSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  /** The raw value the window carried, `null` when it did not carry one. */
  value: z.number().nullable(),
  unit: z.enum(QUALITY_READING_UNITS),
  /** The value as a 0–100 reading, `null` when absent. */
  score: z.number().min(0).max(100).nullable(),
  weight: z.number().nonnegative(),
  direction: z.enum(QUALITY_READING_DIRECTIONS),
  /** Where the value came from, named so a reader can check it. */
  source: z.string().min(1),
  window: z.string().min(1),
});
export type QualityReadingView = z.infer<typeof QualityReadingViewSchema>;

export const QualityDimensionViewSchema = z.object({
  dimension: z.enum(QUALITY_DIMENSION_IDS),
  label: z.string().min(1),
  weight: z.number().nonnegative(),
  score: z.number().min(0).max(100).nullable(),
  /** The share of the dimension's weight the window actually measured, 0–1. */
  confidence: z.number().min(0).max(1),
  status: z.enum(['measured', 'partial', 'unknown']),
  /** Change against the previous window; `null` when either window lacked the score. */
  delta: z.number().nullable(),
  readings: z.array(QualityReadingViewSchema),
});
export type QualityDimensionView = z.infer<typeof QualityDimensionViewSchema>;

export const QualityDriverSchema = z.object({
  dimension: z.enum(QUALITY_DIMENSION_IDS),
  key: z.string().min(1),
  label: z.string().min(1),
  /** Signed points this reading moved the composite: positive raised it, negative lowered it. */
  contribution: z.number(),
  direction: z.enum(['up', 'down']),
  score: z.number().min(0).max(100),
  /** The sentence a reader can act on. */
  action: z.string().min(1),
});
export type QualityDriver = z.infer<typeof QualityDriverSchema>;

export const QualityIndexSchema = z.object({
  window: z.string().min(1),
  /** Weighted mean over the measured dimensions, `null` when none were measured. */
  composite: z.number().min(0).max(100).nullable(),
  /** Composite confidence in 0–1, lowered by every unmeasured dimension and reading. */
  confidence: z.number().min(0).max(1),
  delta: z.number().nullable(),
  dimensions: z.array(QualityDimensionViewSchema).length(6),
  /** At most three; positive and negative contributions, largest magnitude first. */
  drivers: z.array(QualityDriverSchema).max(3),
  /** The single reading with the largest expected gain, or `null` when everything is at target. */
  suggestedAction: QualityDriverSchema.nullable(),
  unavailable: z.array(z.enum(QUALITY_DIMENSION_IDS)),
});
export type QualityIndex = z.infer<typeof QualityIndexSchema>;

export const QualityIndexHistoryPointSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  window: z.string().min(1),
  composite: z.number().min(0).max(100).nullable(),
  confidence: z.number().min(0).max(1),
});
export type QualityIndexHistoryPoint = z.infer<typeof QualityIndexHistoryPointSchema>;

export const QualityIndexHistorySchema = z.object({
  points: z.array(QualityIndexHistoryPointSchema),
});
export type QualityIndexHistory = z.infer<typeof QualityIndexHistorySchema>;

export const QualityPortfolioRowSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().min(1),
  composite: z.number().min(0).max(100).nullable(),
  confidence: z.number().min(0).max(1),
  dimensions: z.record(z.enum(QUALITY_DIMENSION_IDS), z.number().min(0).max(100).nullable()),
});
export type QualityPortfolioRow = z.infer<typeof QualityPortfolioRowSchema>;

export const QualityPortfolioSchema = z.object({
  window: z.string().min(1),
  projects: z.array(QualityPortfolioRowSchema),
  best: z.string().nullable(),
  worst: z.string().nullable(),
});
export type QualityPortfolio = z.infer<typeof QualityPortfolioSchema>;
