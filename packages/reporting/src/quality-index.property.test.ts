import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  QUALITY_DIMENSIONS,
  QUALITY_METRICS,
  qualityIndex,
  type QualityMetricKey,
  type QualityReadingInput,
} from './quality-index.js';

/**
 * Property suite for the Quality Index (W2).
 *
 * QI-1: every score, the composite and confidence stay in their ranges, and all six dimensions
 * are present whether measured or not.
 * QI-2: missing evidence never reads as 100 — a partial dimension and a window with an
 * unmeasured dimension stay below the ceiling.
 * QI-3: improving a higher-is-better reading never lowers its dimension or the composite.
 * QI-4: scaling every weight by one positive constant changes nothing — the weights are
 * relative, and a workspace that doubles all of them means the same index.
 */
const SEED = 20261212;
const params = { seed: SEED, numRuns: 200 } as const;

const KEYS = QUALITY_METRICS.map((metric) => metric.key) as QualityMetricKey[];
const value = fc.oneof(fc.constant(null), fc.double({ min: 0, max: 200, noNaN: true }));
const readingsArb: fc.Arbitrary<QualityReadingInput[]> = fc
  .array(fc.record({ key: fc.constantFrom(...KEYS), value }), { maxLength: 40 })
  .map((entries) => entries);

describe('QI-1: the index stays inside its ranges', () => {
  it('keeps every score in 0–100, confidence in 0–1 and all six dimensions present', () => {
    fc.assert(
      fc.property(readingsArb, (readings) => {
        const result = qualityIndex({ readings });
        expect(result.dimensions).toHaveLength(6);
        expect(result.dimensions.map((dimension) => dimension.dimension)).toEqual([
          ...QUALITY_DIMENSIONS,
        ]);
        for (const dimension of result.dimensions) {
          if (dimension.score !== null) {
            expect(dimension.score).toBeGreaterThanOrEqual(0);
            expect(dimension.score).toBeLessThanOrEqual(100);
          }
          expect(dimension.confidence).toBeGreaterThanOrEqual(0);
          expect(dimension.confidence).toBeLessThanOrEqual(1);
        }
        if (result.composite !== null) {
          expect(result.composite).toBeGreaterThanOrEqual(0);
          expect(result.composite).toBeLessThanOrEqual(100);
        }
        expect(result.confidence).toBeGreaterThanOrEqual(0);
        expect(result.confidence).toBeLessThanOrEqual(1);
        expect(result.unavailable).toEqual(
          result.dimensions
            .filter((dimension) => dimension.status === 'unknown')
            .map((dimension) => dimension.dimension),
        );
      }),
      params,
    );
  });
});

describe('QI-2: missing evidence never reads as 100', () => {
  it('caps a partial dimension and a window with gaps below the ceiling', () => {
    fc.assert(
      fc.property(readingsArb, (readings) => {
        const result = qualityIndex({ readings });
        for (const dimension of result.dimensions) {
          if (dimension.status === 'partial' && dimension.score !== null) {
            expect(dimension.score).toBeLessThan(100);
          }
        }
        const missing = KEYS.some(
          (key) => !readings.some((reading) => reading.key === key && reading.value !== null),
        );
        if (missing && result.composite !== null) {
          expect(result.composite).toBeLessThan(100);
        }
      }),
      params,
    );
  });
});

describe('QI-3: a better reading never lowers the index', () => {
  it('is monotone in a higher-is-better reading', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 85, max: 100, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (a, step) => {
          const b = Math.min(100, a + step * 15);
          const at = (passRate: number) =>
            qualityIndex({
              readings: [{ key: 'stability.passRate', value: passRate }],
            });
          const before = at(a);
          const after = at(b);
          const beforeStability = before.dimensions.find((d) => d.dimension === 'stability');
          const afterStability = after.dimensions.find((d) => d.dimension === 'stability');
          expect(afterStability?.score ?? 0).toBeGreaterThanOrEqual(beforeStability?.score ?? 0);
          if (before.composite !== null && after.composite !== null) {
            expect(after.composite).toBeGreaterThanOrEqual(before.composite);
          }
        },
      ),
      params,
    );
  });
});

describe('QI-4: weights are relative', () => {
  it('is unchanged when every weight is scaled by one positive constant', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 100, noNaN: true }), (scale) => {
        const readings: QualityReadingInput[] = [
          { key: 'stability.passRate', value: 99 },
          { key: 'confidence.diffCoverage', value: 85 },
          { key: 'security.openCritical', value: 1 },
        ];
        const base = qualityIndex({ readings });
        const scaled = qualityIndex({
          readings,
          weights: {
            stability: 25 * scale,
            speed: 15 * scale,
            confidence: 20 * scale,
            security: 15 * scale,
            cleanliness: 10 * scale,
            delivery: 15 * scale,
          },
        });
        expect(scaled.composite).toBe(base.composite);
        expect(scaled.dimensions.map((dimension) => dimension.score)).toEqual(
          base.dimensions.map((dimension) => dimension.score),
        );
        expect(scaled.confidence).toBe(base.confidence);
      }),
      params,
    );
  });
});

describe('the property harness can fail', () => {
  it('refutes the claim that an empty window scores 100', () => {
    expect(() =>
      fc.assert(
        fc.property(fc.constant(null), () => {
          expect(qualityIndex({ readings: [] }).composite).toBe(100);
        }),
        { seed: SEED, numRuns: 1 },
      ),
    ).toThrow();
  });
});
