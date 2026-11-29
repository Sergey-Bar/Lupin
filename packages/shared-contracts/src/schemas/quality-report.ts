import { z } from 'zod/v4';

/**
 * The Quality & Health report model: long format, one row per figure.
 *
 * Long format rather than a nested document because the same model is rendered three ways —
 * HTML, CSV and JSON — and a CSV of nested sections is either a second model or a flattened
 * copy that drifts. A row names its section, metric, value, unit, window, source and
 * observation time, so the JSON and the spreadsheet carry the same provenance.
 *
 * **`value: null` means not measured.** It is never a zero: a figure nobody read must not be
 * indistinguishable from a figure that was read and was zero.
 */
export const QUALITY_REPORT_SECTIONS = [
  'verdict',
  'pulse',
  'health',
  'tests',
  'campaign',
  'findings',
  'supply-chain',
] as const;
export const QualityReportSectionSchema = z.enum(QUALITY_REPORT_SECTIONS);
export type QualityReportSection = z.infer<typeof QualityReportSectionSchema>;

export const QualityReportMetricSchema = z.object({
  section: QualityReportSectionSchema,
  metric: z.string().min(1),
  value: z.union([z.number(), z.string()]).nullable(),
  unit: z.string(),
  /** The window the value covers, e.g. `7d`, `release`, `latest`. */
  window: z.string(),
  /** The endpoint or file the figure came from. */
  source: z.string(),
  observedAt: z.string().nullable(),
  /** False exactly when `value` is null. Stated rather than inferred by a reader. */
  measured: z.boolean(),
});
export type QualityReportMetric = z.infer<typeof QualityReportMetricSchema>;

export const QualityReportSchema = z.object({
  schemaVersion: z.literal('1'),
  scope: z.enum(['project', 'install']),
  projectId: z.string().nullable(),
  generatedAt: z.string(),
  metrics: z.array(QualityReportMetricSchema),
});
export type QualityReport = z.infer<typeof QualityReportSchema>;
