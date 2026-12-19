import { z } from 'zod/v4';

/**
 * Alert rules and transition events (QA OS W6).
 *
 * A rule watches `quality.composite` for one project with `above` or `below` a threshold. An
 * event is a **transition** (fire once, resolve once), deduplicated per rule and UTC day so a
 * re-run of the nightly job cannot duplicate a crossing.
 */
export const ALERT_COMPARATORS = ['above', 'below'] as const;
const AlertRuleFields = {
  projectId: z.string().uuid(),
  name: z.string().min(1).max(200),
  comparator: z.enum(ALERT_COMPARATORS),
  threshold: z.number(),
  window: z.string().min(1).max(20),
  enabled: z.boolean(),
};

export const AlertRuleBodySchema = z.object({
  projectId: AlertRuleFields.projectId,
  name: AlertRuleFields.name,
  comparator: AlertRuleFields.comparator,
  threshold: AlertRuleFields.threshold,
  window: AlertRuleFields.window.default('7d'),
  enabled: AlertRuleFields.enabled.default(true),
});
export type AlertRuleBody = z.infer<typeof AlertRuleBodySchema>;

/** A patch names only what changes; it must not reset `window` or `enabled` to their defaults. */
export const AlertRulePatchSchema = z.object(AlertRuleFields).partial();
export type AlertRulePatch = z.infer<typeof AlertRulePatchSchema>;

export const AlertRuleViewSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  name: z.string().min(1),
  metric: z.string().min(1),
  comparator: z.enum(ALERT_COMPARATORS),
  threshold: z.number(),
  window: z.string().min(1),
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AlertRuleView = z.infer<typeof AlertRuleViewSchema>;
export const AlertRulesResponseSchema = z.object({ rules: z.array(AlertRuleViewSchema) });

export const AlertEventViewSchema = z.object({
  id: z.string().uuid(),
  ruleId: z.string().uuid(),
  projectId: z.string().uuid(),
  value: z.number(),
  firedAt: z.string(),
  resolvedAt: z.string().nullable(),
});
export type AlertEventView = z.infer<typeof AlertEventViewSchema>;

/**
 * One page of transitions, newest first.
 *
 * `truncated` is part of the answer because a bounded list without it says the project has
 * no older transition. The endpoint returns the newest page and this flag; a reader that
 * ignores it is showing a partial history as the whole one.
 */
export const AlertEventsResponseSchema = z.object({
  events: z.array(AlertEventViewSchema),
  truncated: z.boolean().default(false),
});
export type AlertEventsResponse = z.infer<typeof AlertEventsResponseSchema>;
