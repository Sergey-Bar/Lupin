import { z } from 'zod/v4';

/**
 * Smart tags (QA OS W3): the contract the evaluator and every view share.
 *
 * A tag is a statement about evidence, not a stored state. It carries the reason and the
 * moment it began, so a person can check it; the rules table only changes thresholds and can
 * disable a rule, it cannot invent a tag without observations behind it.
 */
export const SMART_TAGS = [
  'flaky',
  'new-failure',
  'always-failing',
  'slow',
  'performance-anomaly',
] as const;
export type SmartTag = (typeof SMART_TAGS)[number];

export const SMART_TAG_OBSERVATION_STATUSES = [
  'passed',
  'failed',
  'flaky',
  'skipped',
  'blocked',
  'unknown',
] as const;
export type SmartTagObservationStatus = (typeof SMART_TAG_OBSERVATION_STATUSES)[number];

export const SmartTagObservationSchema = z.object({
  /** The test's stable identity across runs. */
  testId: z.string().min(1),
  title: z.string().min(1).optional(),
  status: z.enum(SMART_TAG_OBSERVATION_STATUSES),
  durationMs: z.number().nonnegative().nullable().optional(),
  occurredAt: z.iso.datetime({ offset: true }),
});
export type SmartTagObservation = z.infer<typeof SmartTagObservationSchema>;

export const SmartTagThresholdsSchema = z.object({
  minFlips: z.number().int().positive().optional(),
  minRuns: z.number().int().positive().optional(),
  minSeconds: z.number().nonnegative().optional(),
  multiple: z.number().positive().optional(),
});
export type SmartTagThresholds = z.infer<typeof SmartTagThresholdsSchema>;

export const SmartTagRuleSchema = z.object({
  enabled: z.boolean(),
  thresholds: SmartTagThresholdsSchema.default({}),
});
export type SmartTagRule = z.infer<typeof SmartTagRuleSchema>;

export const SmartTagRulesSchema = z.object({
  flaky: SmartTagRuleSchema,
  'new-failure': SmartTagRuleSchema,
  'always-failing': SmartTagRuleSchema,
  slow: SmartTagRuleSchema,
  'performance-anomaly': SmartTagRuleSchema,
});
export type SmartTagRules = z.infer<typeof SmartTagRulesSchema>;

export const SmartTagMatchSchema = z.object({
  tag: z.enum(SMART_TAGS),
  reason: z.string().min(1),
  since: z.iso.datetime({ offset: true }),
});
export type SmartTagMatch = z.infer<typeof SmartTagMatchSchema>;

export const SmartTaggedTestSchema = z.object({
  testId: z.string().min(1),
  title: z.string().min(1),
  tags: z.array(SmartTagMatchSchema).min(1),
});
export type SmartTaggedTest = z.infer<typeof SmartTaggedTestSchema>;

export const SmartTaggedTestsSchema = z.object({
  window: z.string().min(1),
  tests: z.array(SmartTaggedTestSchema),
  rules: SmartTagRulesSchema,
});
export type SmartTaggedTests = z.infer<typeof SmartTaggedTestsSchema>;
