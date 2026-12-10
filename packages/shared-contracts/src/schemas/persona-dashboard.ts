import { z } from 'zod/v4';
import { ChangeRiskSchema } from './change-risk.js';
import { CockpitSchema } from './cockpit.js';
import { FlakeCostSchema } from './flake-cost.js';
import { HealthGradeSchema } from './health.js';
import { ReleaseReadinessCardSchema } from './qa-insights.js';
import { QualityPulseSchema } from './quality-pulse.js';
import { ScorecardSchema } from './scorecard.js';

/**
 * One versioned dashboard payload for every persona (plan 1796021458635 task 2.2).
 *
 * The seven readings already exist and already have their own schema; this object composes
 * them and adds no number of its own. A reading that could not be produced is `null` and
 * **must** be named in `missing` with the reason, so a page can say "unknown, because …"
 * instead of drawing a zero. The version is a literal: a field that changes shape changes
 * this number, and a client that does not know it declines rather than guessing.
 */
export const PERSONA_DASHBOARD_VERSION = 1;

export const PERSONA_DASHBOARD_READINGS = [
  'cockpit',
  'readiness',
  'pulse',
  'flakeCost',
  'changeRisk',
  'repoHealth',
  'testEffectiveness',
] as const;
export const PersonaDashboardReadingSchema = z.enum(PERSONA_DASHBOARD_READINGS);
export type PersonaDashboardReading = z.infer<typeof PersonaDashboardReadingSchema>;

export const PersonaDashboardMissingSchema = z.object({
  reading: PersonaDashboardReadingSchema,
  reason: z.string().min(1),
});
export type PersonaDashboardMissing = z.infer<typeof PersonaDashboardMissingSchema>;

export const PersonaDashboardSchema = z.object({
  version: z.literal(PERSONA_DASHBOARD_VERSION),
  projectId: z.string().nullable(),
  /** ISO-8601, the moment the readings were assembled. */
  generatedAt: z.string(),
  cockpit: CockpitSchema.nullable(),
  readiness: ReleaseReadinessCardSchema.nullable(),
  pulse: QualityPulseSchema.nullable(),
  flakeCost: z.array(FlakeCostSchema).readonly().nullable(),
  changeRisk: z.array(ChangeRiskSchema).readonly().nullable(),
  repoHealth: HealthGradeSchema.nullable(),
  testEffectiveness: ScorecardSchema.nullable(),
  missing: z.array(PersonaDashboardMissingSchema).readonly(),
});
export type PersonaDashboard = z.infer<typeof PersonaDashboardSchema>;
