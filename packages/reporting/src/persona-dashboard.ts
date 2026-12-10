import {
  PERSONA_DASHBOARD_VERSION,
  type ChangeRisk,
  type Cockpit,
  type FlakeCost,
  type HealthGrade,
  type PersonaDashboard,
  type PersonaDashboardMissing,
  type PersonaDashboardReading,
  type QualityPulse,
  type ReleaseReadinessCard,
  type Scorecard,
} from '@lupin/shared-contracts';

/**
 * One composition for the persona dashboard (plan 1796021458635 task 2.2).
 *
 * The readings are fetched elsewhere — the cockpit service, the pulse service, the flake
 * model, the change-risk service, repository health and the effectiveness scorecard — and
 * this function only puts them in one versioned object. It computes nothing, which is the
 * point: a second calculation here would be a second authority for a number the page already
 * gets from its owner.
 *
 * A reading that could not be produced is `null`, and every `null` is named in `missing`
 * with a reason. The caller that knows why (no policy, no runs, no sync) passes the reason;
 * one that forgets gets `no reading was supplied`, so a page can never draw a missing number
 * as a zero.
 */

/** The readings this composition carries, in the order the schema declares them. */
const READINGS: readonly PersonaDashboardReading[] = [
  'cockpit',
  'readiness',
  'pulse',
  'flakeCost',
  'changeRisk',
  'repoHealth',
  'testEffectiveness',
];

export interface PersonaDashboardReadings {
  cockpit: Cockpit | null;
  readiness: ReleaseReadinessCard | null;
  pulse: QualityPulse | null;
  flakeCost: readonly FlakeCost[] | null;
  changeRisk: readonly ChangeRisk[] | null;
  repoHealth: HealthGrade | null;
  testEffectiveness: Scorecard | null;
  /** The reasons the caller knows for each absent reading. */
  missing?: readonly PersonaDashboardMissing[];
}

/**
 * Assemble the dashboard. Every absent reading gets exactly one reason, and the caller's
 * reasons win over the default.
 *
 * @param projectId the project the readings are about, or `null` for an installation view
 * @param now the moment the payload is assembled
 * @param readings the already-computed values, or `null` for each one that is missing
 * @returns a payload that satisfies `PersonaDashboardSchema`
 */
export function buildPersonaDashboard(
  projectId: string | null,
  now: Date,
  readings: PersonaDashboardReadings,
): PersonaDashboard {
  const missing: PersonaDashboardMissing[] = [...(readings.missing ?? [])];
  for (const reading of READINGS) {
    if (readings[reading] !== null) continue;
    if (missing.some((entry) => entry.reading === reading)) continue;
    missing.push({ reading, reason: 'no reading was supplied' });
  }
  return {
    version: PERSONA_DASHBOARD_VERSION,
    projectId,
    generatedAt: now.toISOString(),
    cockpit: readings.cockpit,
    readiness: readings.readiness,
    pulse: readings.pulse,
    flakeCost: readings.flakeCost,
    changeRisk: readings.changeRisk,
    repoHealth: readings.repoHealth,
    testEffectiveness: readings.testEffectiveness,
    missing,
  };
}
