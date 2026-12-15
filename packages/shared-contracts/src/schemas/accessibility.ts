import { z } from 'zod/v4';

/**
 * Accessibility slice (QA OS W5): health findings limited to `dimension = accessibility`,
 * grouped by rule, severity and page.
 *
 * Severity is the one the axe adapter recorded (its impact mapped one band below the security
 * table's scale), not a re-derivation here. A suppressed row whose expiry has passed is
 * returned as `open` by the service, so the page and the grade cannot disagree about it.
 */
export const ACCESSIBILITY_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export const AccessibilityFindingRowSchema = z.object({
  ruleId: z.string().min(1),
  severity: z.enum(ACCESSIBILITY_SEVERITIES),
  path: z.string().nullable(),
  open: z.number().int().nonnegative(),
  accepted: z.number().int().nonnegative(),
  suppressed: z.number().int().nonnegative(),
});
export type AccessibilityFindingRow = z.infer<typeof AccessibilityFindingRowSchema>;

export const AccessibilitySummarySchema = z.object({
  branch: z.string().min(1),
  totals: z.object({
    critical: z.number().int().nonnegative(),
    high: z.number().int().nonnegative(),
    medium: z.number().int().nonnegative(),
    low: z.number().int().nonnegative(),
    info: z.number().int().nonnegative(),
  }),
  rows: z.array(AccessibilityFindingRowSchema),
});
export type AccessibilitySummary = z.infer<typeof AccessibilitySummarySchema>;
