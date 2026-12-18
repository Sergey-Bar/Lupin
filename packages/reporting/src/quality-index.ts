import type {
  QualityDimensionId,
  QualityDimensionView,
  QualityDriver,
  QualityIndex,
  QualityReadingDirection,
  QualityReadingUnit,
  QualityReadingView,
} from '@lupin/shared-contracts';
import { QUALITY_DIMENSION_IDS } from '@lupin/shared-contracts';

/**
 * The Quality Index (QA OS W2): one pure model over six dimensions.
 *
 * Every input is a **named reading** with a unit, a direction, a floor and a target. A reading
 * the window did not carry is `null`, and a dimension with no reading is `unknown` rather than
 * a good value. Confidence is the share of weight the window actually measured, and a partial
 * dimension is capped below 100 — an index that fills its gaps with perfection is worse than
 * one that says it does not know.
 *
 * The model decides nothing about where a value comes from: `source` names the reader, and the
 * API assembles the readings from the stores it already has. Two windows produce a delta; the
 * drivers are the readings whose distance from 50 moved the composite most, and the suggested
 * action is the reading with the largest available gain.
 */

export const QUALITY_DIMENSION_WEIGHTS: Readonly<Record<QualityDimensionId, number>> = {
  stability: 25,
  speed: 15,
  confidence: 20,
  security: 15,
  cleanliness: 10,
  delivery: 15,
};

const DIMENSION_LABELS: Readonly<Record<QualityDimensionId, string>> = {
  stability: 'Stability',
  speed: 'Speed',
  confidence: 'Confidence',
  security: 'Security',
  cleanliness: 'Cleanliness',
  delivery: 'Delivery',
};

interface MetricSpec {
  key: string;
  dimension: QualityDimensionId;
  label: string;
  unit: QualityReadingUnit;
  direction: QualityReadingDirection;
  /** The raw value that scores 0. */
  floor: number;
  /** The raw value that scores 100. */
  target: number;
  weight: number;
  source: string;
}

export const QUALITY_METRICS = [
  {
    key: 'stability.passRate',
    dimension: 'stability',
    label: 'Pass rate',
    unit: 'percent',
    direction: 'higher-is-better',
    floor: 85,
    target: 100,
    weight: 3,
    source: 'execution runs',
  },
  {
    key: 'stability.flakeRate',
    dimension: 'stability',
    label: 'Flake rate',
    unit: 'percent',
    direction: 'lower-is-better',
    floor: 5,
    target: 0,
    weight: 2,
    source: 'execution runs',
  },
  {
    key: 'stability.failingTests',
    dimension: 'stability',
    label: 'Failing tests',
    unit: 'count',
    direction: 'lower-is-better',
    floor: 20,
    target: 0,
    weight: 2,
    source: 'execution runs',
  },
  {
    key: 'speed.p50RunSeconds',
    dimension: 'speed',
    label: 'Median run duration',
    unit: 'seconds',
    direction: 'lower-is-better',
    floor: 300,
    target: 60,
    weight: 2,
    source: 'execution runs',
  },
  {
    key: 'speed.p95RunSeconds',
    dimension: 'speed',
    label: 'p95 run duration',
    unit: 'seconds',
    direction: 'lower-is-better',
    floor: 1200,
    target: 300,
    weight: 2,
    source: 'execution runs',
  },
  {
    key: 'speed.queueWaitSeconds',
    dimension: 'speed',
    label: 'Queue wait',
    unit: 'seconds',
    direction: 'lower-is-better',
    floor: 300,
    target: 30,
    weight: 1,
    source: 'execution store',
  },
  {
    key: 'speed.slowTestShare',
    dimension: 'speed',
    label: 'Slow-test share',
    unit: 'percent',
    direction: 'lower-is-better',
    floor: 10,
    target: 0,
    weight: 1,
    source: 'execution runs',
  },
  {
    key: 'confidence.diffCoverage',
    dimension: 'confidence',
    label: 'Diff coverage',
    unit: 'percent',
    direction: 'higher-is-better',
    floor: 50,
    target: 95,
    weight: 3,
    source: 'scan history',
  },
  {
    key: 'confidence.coverage',
    dimension: 'confidence',
    label: 'Coverage',
    unit: 'percent',
    direction: 'higher-is-better',
    floor: 50,
    target: 95,
    weight: 2,
    source: 'scan history',
  },
  {
    key: 'confidence.automationCoverage',
    dimension: 'confidence',
    label: 'Automation coverage',
    unit: 'percent',
    direction: 'higher-is-better',
    floor: 40,
    target: 95,
    weight: 2,
    source: 'quality desk',
  },
  {
    key: 'confidence.hollowTests',
    dimension: 'confidence',
    label: 'Hollow tests',
    unit: 'count',
    direction: 'lower-is-better',
    floor: 10,
    target: 0,
    weight: 2,
    source: 'test health',
  },
  {
    key: 'security.openCritical',
    dimension: 'security',
    label: 'Open critical findings',
    unit: 'count',
    direction: 'lower-is-better',
    floor: 10,
    target: 0,
    weight: 3,
    source: 'findings ledger',
  },
  {
    key: 'security.openHigh',
    dimension: 'security',
    label: 'Open high findings',
    unit: 'count',
    direction: 'lower-is-better',
    floor: 50,
    target: 0,
    weight: 2,
    source: 'findings ledger',
  },
  {
    key: 'security.mttrHours',
    dimension: 'security',
    label: 'Security MTTR',
    unit: 'seconds',
    direction: 'lower-is-better',
    floor: 168,
    target: 24,
    weight: 2,
    source: 'findings ledger',
  },
  {
    key: 'cleanliness.hygieneFindings',
    dimension: 'cleanliness',
    label: 'Test-hygiene findings',
    unit: 'count',
    direction: 'lower-is-better',
    floor: 50,
    target: 0,
    weight: 2,
    source: 'test hygiene scan',
  },
  {
    key: 'cleanliness.agentConfigFindings',
    dimension: 'cleanliness',
    label: 'Agent-config findings',
    unit: 'count',
    direction: 'lower-is-better',
    floor: 20,
    target: 0,
    weight: 1,
    source: 'agent-config scan',
  },
  {
    key: 'cleanliness.repoHealth',
    dimension: 'cleanliness',
    label: 'Repository health',
    unit: 'score',
    direction: 'higher-is-better',
    floor: 50,
    target: 95,
    weight: 2,
    source: 'repository health',
  },
  {
    key: 'delivery.deploymentFrequency',
    dimension: 'delivery',
    label: 'Deployment frequency',
    unit: 'per-day',
    direction: 'higher-is-better',
    floor: 0.2,
    target: 5,
    weight: 2,
    source: 'DORA',
  },
  {
    key: 'delivery.leadTimeHours',
    dimension: 'delivery',
    label: 'Lead time',
    unit: 'seconds',
    direction: 'lower-is-better',
    floor: 72,
    target: 4,
    weight: 2,
    source: 'DORA',
  },
  {
    key: 'delivery.changeFailureRate',
    dimension: 'delivery',
    label: 'Change failure rate',
    unit: 'percent',
    direction: 'lower-is-better',
    floor: 30,
    target: 5,
    weight: 2,
    source: 'DORA',
  },
  {
    key: 'delivery.restoreHours',
    dimension: 'delivery',
    label: 'Time to restore',
    unit: 'seconds',
    direction: 'lower-is-better',
    floor: 48,
    target: 2,
    weight: 2,
    source: 'DORA',
  },
  {
    key: 'delivery.gatePassRate',
    dimension: 'delivery',
    label: 'Gate pass rate',
    unit: 'percent',
    direction: 'higher-is-better',
    floor: 70,
    target: 100,
    weight: 2,
    source: 'execution runs',
  },
] as const satisfies readonly MetricSpec[];

export type QualityMetricKey = (typeof QUALITY_METRICS)[number]['key'];

export interface QualityReadingInput {
  key: QualityMetricKey;
  value: number | null;
  window?: string;
  source?: string;
}

export interface QualityIndexInput {
  readings: readonly QualityReadingInput[];
  /** The window before this one, when there is one, for the delta. */
  previous?: readonly QualityReadingInput[];
  window?: string;
  /** Per-workspace overrides; a dimension keeps its default weight when omitted. */
  weights?: Partial<Record<QualityDimensionId, number>>;
}

export function qualityIndex(input: QualityIndexInput): QualityIndex {
  const weights = resolveWeights(input.weights);
  const totalWeight = sumWeights(weights);
  const window = input.window ?? firstWindow(input.readings) ?? '7d';
  const current = evaluate(input.readings, weights, window);
  const previous =
    input.previous === undefined ? undefined : evaluate(input.previous, weights, window);

  const dimensions = current.dimensions.map((dimension) => {
    const before = previous?.dimensions.find(
      (candidate) => candidate.dimension === dimension.dimension,
    );
    const delta =
      before?.score === null || before?.score === undefined || dimension.score === null
        ? null
        : round1(dimension.score - before.score);
    return { ...dimension, delta };
  });

  const compositeDelta =
    previous?.composite === null || previous?.composite === undefined || current.composite === null
      ? null
      : round1(current.composite - previous.composite);

  const scoredDrivers =
    totalWeight === 0
      ? []
      : current.readingScores
          .map((reading) => {
            const dimensionX = weights[reading.dimension] / totalWeight;
            const readingX = reading.weight / reading.dimensionWeight;
            const contribution = round2(dimensionX * readingX * (reading.score - 50));
            return {
              dimension: reading.dimension,
              key: reading.key,
              label: reading.label,
              contribution,
              direction: contribution >= 0 ? ('up' as const) : ('down' as const),
              score: round1(reading.score),
              action:
                reading.score >= 50
                  ? `Keep ${reading.label.toLowerCase()}`
                  : `Improve ${reading.label.toLowerCase()}`,
            } satisfies QualityDriver;
          })
          .filter((driver) => driver.contribution !== 0)
          .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
  // A page that lists only what raised the index hides the reading that lowered it. The three
  // largest magnitudes are kept, and when none of them is negative the worst gap takes the
  // first place it displaces — the driver list explains both directions or it does not explain.
  let drivers = scoredDrivers.slice(0, 3);
  const worst = scoredDrivers.find((driver) => driver.contribution < 0);
  if (worst !== undefined && !drivers.some((driver) => driver.contribution < 0)) {
    drivers = [worst, ...drivers.slice(0, 2)];
  }

  const suggestedAction =
    totalWeight === 0
      ? undefined
      : current.readingScores
          .map((reading) => {
            const expected =
              (weights[reading.dimension] / totalWeight) *
              (reading.weight / reading.dimensionWeight) *
              (100 - reading.score);
            return { reading, expected };
          })
          .filter((candidate) => candidate.expected > 0)
          .sort((a, b) => b.expected - a.expected)[0];

  return {
    window,
    composite: current.composite,
    confidence: current.confidence,
    delta: compositeDelta,
    dimensions,
    drivers,
    suggestedAction:
      suggestedAction === undefined
        ? null
        : {
            dimension: suggestedAction.reading.dimension,
            key: suggestedAction.reading.key,
            label: suggestedAction.reading.label,
            contribution: round2(suggestedAction.expected),
            direction: 'up',
            score: round1(suggestedAction.reading.score),
            action: `Improve ${suggestedAction.reading.label.toLowerCase()}`,
          },
    unavailable: dimensions
      .filter((dimension) => dimension.status === 'unknown')
      .map((dimension) => dimension.dimension),
  };
}

interface ReadingScore {
  key: QualityMetricKey;
  dimension: QualityDimensionId;
  label: string;
  score: number;
  weight: number;
  dimensionWeight: number;
}

interface Evaluated {
  dimensions: Omit<QualityDimensionView, 'delta'>[];
  composite: number | null;
  confidence: number;
  readingScores: ReadingScore[];
}

/** One dimension's views and the scored readings it contributes. */
function evaluateDimension(
  dimensionId: (typeof QUALITY_DIMENSION_IDS)[number],
  supplied: ReadonlyMap<string, QualityReadingInput>,
  weights: Readonly<Record<QualityDimensionId, number>>,
  window: string,
): { dimension: Omit<QualityDimensionView, 'delta'>; readingScores: ReadingScore[] } {
  const specs = QUALITY_METRICS.filter((metric) => metric.dimension === dimensionId);
  const dimensionWeight = specs.reduce((sum, spec) => sum + spec.weight, 0);
  const readingScores: ReadingScore[] = [];
  const views: QualityReadingView[] = specs.map((spec) => {
    const input = supplied.get(spec.key);
    const value = input?.value ?? null;
    const score = value === null ? null : scoreFor(spec, value);
    if (score !== null) {
      readingScores.push({
        key: spec.key as QualityMetricKey,
        dimension: dimensionId,
        label: spec.label,
        score,
        weight: spec.weight,
        dimensionWeight,
      });
    }
    return {
      key: spec.key,
      label: spec.label,
      value,
      unit: spec.unit,
      score: score === null ? null : round1(score),
      weight: spec.weight,
      direction: spec.direction,
      source: input?.source ?? spec.source,
      window: input?.window ?? window,
    };
  });
  const available = views.filter(
    (view): view is QualityReadingView & { score: number } => view.score !== null,
  );
  const availableWeight = specs.reduce(
    (sum, spec) =>
      sum + (supplied.has(spec.key) && supplied.get(spec.key)?.value != null ? spec.weight : 0),
    0,
  );
  const measuredWeight = specs.reduce(
    (sum, spec) =>
      sum + (views.find((view) => view.key === spec.key)?.score !== null ? spec.weight : 0),
    0,
  );
  const rawScore =
    measuredWeight === 0
      ? null
      : available.reduce((sum, view) => sum + view.score * metricWeight(specs, view.key), 0) /
        measuredWeight;
  const partial = measuredWeight > 0 && measuredWeight < dimensionWeight;
  const score = rawScore === null ? null : partial ? Math.min(rawScore, 99) : rawScore;
  return {
    dimension: {
      dimension: dimensionId,
      label: DIMENSION_LABELS[dimensionId],
      weight: weights[dimensionId],
      score: score === null ? null : round1(score),
      confidence:
        dimensionWeight === 0 ? 0 : round2(Math.min(1, availableWeight / dimensionWeight)),
      status: measuredWeight === 0 ? 'unknown' : partial ? 'partial' : 'measured',
      readings: views,
    },
    readingScores,
  };
}

/** The composite and confidence over the measured dimensions. */
function summarise(
  dimensions: readonly Omit<QualityDimensionView, 'delta'>[],
  totalWeight: number,
): { composite: number | null; confidence: number } {
  const measured = dimensions.filter(
    (dimension) => dimension.score !== null && dimension.weight > 0,
  );
  const measuredWeight = measured.reduce((sum, dimension) => sum + dimension.weight, 0);
  const composite =
    measuredWeight === 0
      ? null
      : measured.reduce(
          (sum, dimension) => sum + (dimension.score as number) * dimension.weight,
          0,
        ) / measuredWeight;
  const confidence =
    totalWeight === 0
      ? 0
      : dimensions.reduce((sum, dimension) => sum + dimension.weight * dimension.confidence, 0) /
        totalWeight;
  const capped = composite !== null && confidence < 1 ? Math.min(composite, 99) : composite;
  return {
    composite: capped === null ? null : round1(capped),
    confidence: round2(confidence),
  };
}

function evaluate(
  readings: readonly QualityReadingInput[],
  weights: Readonly<Record<QualityDimensionId, number>>,
  window: string,
): Evaluated {
  const supplied = new Map<string, QualityReadingInput>();
  for (const reading of readings) supplied.set(reading.key, reading);
  const totalWeight = sumWeights(weights);
  const dimensions: Omit<QualityDimensionView, 'delta'>[] = [];
  const readingScores: ReadingScore[] = [];
  for (const dimensionId of QUALITY_DIMENSION_IDS) {
    const one = evaluateDimension(dimensionId, supplied, weights, window);
    dimensions.push(one.dimension);
    readingScores.push(...one.readingScores);
  }
  return { dimensions, ...summarise(dimensions, totalWeight), readingScores };
}

function resolveWeights(
  overrides: Partial<Record<QualityDimensionId, number>> | undefined,
): Record<QualityDimensionId, number> {
  const resolved = { ...QUALITY_DIMENSION_WEIGHTS };
  for (const [dimension, value] of Object.entries(overrides ?? {})) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`quality index weight for ${dimension} must be a finite non-negative number`);
    }
    resolved[dimension as QualityDimensionId] = value;
  }
  return resolved;
}

function scoreFor(spec: MetricSpec, value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (spec.direction === 'higher-is-better') {
    if (spec.target === spec.floor) return value >= spec.target ? 100 : 0;
    return clamp(((value - spec.floor) / (spec.target - spec.floor)) * 100);
  }
  if (spec.floor === spec.target) return value <= spec.target ? 100 : 0;
  return clamp(((spec.floor - value) / (spec.floor - spec.target)) * 100);
}

const clamp = (value: number): number => Math.min(100, Math.max(0, value));
const sumWeights = (weights: Readonly<Record<QualityDimensionId, number>>): number =>
  QUALITY_DIMENSION_IDS.reduce((sum, dimension) => sum + weights[dimension], 0);
const metricWeight = (specs: readonly MetricSpec[], key: string): number =>
  specs.find((spec) => spec.key === key)?.weight ?? 0;
const firstWindow = (readings: readonly QualityReadingInput[]): string | undefined =>
  readings.find((reading) => reading.window !== undefined)?.window;
const round1 = (value: number): number => Math.round(value * 10) / 10;
const round2 = (value: number): number => Math.round(value * 100) / 100;

export { QUALITY_DIMENSION_IDS };
/** The six dimensions in the order every view renders them; an alias of the contract's list. */
export const QUALITY_DIMENSIONS = QUALITY_DIMENSION_IDS;
