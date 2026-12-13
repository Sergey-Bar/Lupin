import { describe, expect, it } from 'vitest';
import {
  QUALITY_DIMENSIONS,
  qualityIndex,
  type QualityMetricKey,
  type QualityReadingInput,
} from './quality-index.js';

const GOOD: Record<QualityMetricKey, number> = {
  'stability.passRate': 99,
  'stability.flakeRate': 1,
  'stability.failingTests': 2,
  'speed.p50RunSeconds': 120,
  'speed.p95RunSeconds': 400,
  'speed.queueWaitSeconds': 30,
  'speed.slowTestShare': 1,
  'confidence.diffCoverage': 85,
  'confidence.coverage': 82,
  'confidence.automationCoverage': 80,
  'confidence.hollowTests': 1,
  'security.openCritical': 0,
  'security.openHigh': 2,
  'security.mttrHours': 30,
  'cleanliness.hygieneFindings': 5,
  'cleanliness.agentConfigFindings': 0,
  'cleanliness.repoHealth': 90,
  'delivery.deploymentFrequency': 3,
  'delivery.leadTimeHours': 8,
  'delivery.changeFailureRate': 8,
  'delivery.restoreHours': 3,
  'delivery.gatePassRate': 95,
};

const KEYS = Object.keys(GOOD) as QualityMetricKey[];

function readings(
  overrides: Partial<Record<QualityMetricKey, number | null>> = {},
): QualityReadingInput[] {
  return KEYS.map((key) => ({
    key,
    value: overrides[key] === undefined ? GOOD[key] : overrides[key],
    window: '7d',
  }));
}

const index = (input: QualityReadingInput[], previous?: QualityReadingInput[]) =>
  qualityIndex({ readings: input, ...(previous === undefined ? {} : { previous }) });

describe('the Quality Index', () => {
  it('returns all six dimensions in their canonical order and a composite', () => {
    const result = index(readings());
    expect(result.dimensions.map((dimension) => dimension.dimension)).toEqual([
      ...QUALITY_DIMENSIONS,
    ]);
    expect(result.composite).not.toBeNull();
    expect(result.composite).toBeGreaterThan(0);
    expect(result.composite).toBeLessThanOrEqual(100);
    expect(result.dimensions.every((dimension) => dimension.status === 'measured')).toBe(true);
    expect(result.unavailable).toEqual([]);
  });

  it('reports a dimension with no reading as unknown, never as 100', () => {
    const only = readings().filter((reading) => reading.key.startsWith('stability.'));
    const result = index(only);
    const confidence = result.dimensions.find((dimension) => dimension.dimension === 'confidence');
    expect(confidence?.score).toBeNull();
    expect(confidence?.status).toBe('unknown');
    expect(result.unavailable).toContain('confidence');
    expect(result.composite).toBeLessThan(100);
    expect(result.confidence).toBeLessThan(1);
  });

  it('never lets a partially measured dimension read 100', () => {
    const partial = readings().filter(
      (reading) => reading.key === 'stability.passRate' || !reading.key.startsWith('stability.'),
    );
    const stability = index(partial).dimensions.find(
      (dimension) => dimension.dimension === 'stability',
    );
    expect(stability?.status).toBe('partial');
    expect(stability?.confidence).toBeLessThan(1);
    expect(stability?.score).toBeLessThan(100);
  });

  it('honours configured weights without hiding a dimension', () => {
    const stabilityOnly = index(readings(), undefined);
    const weighted = qualityIndex({
      readings: readings(),
      weights: {
        stability: 100,
        speed: 0,
        confidence: 0,
        security: 0,
        cleanliness: 0,
        delivery: 0,
      },
    });
    const stability = weighted.dimensions.find((dimension) => dimension.dimension === 'stability');
    expect(weighted.composite).toBe(stability?.score);
    expect(weighted.dimensions).toHaveLength(6);
    expect(weighted.dimensions.some((dimension) => dimension.weight === 0)).toBe(true);
    expect(stabilityOnly.composite).not.toBe(weighted.composite);
  });

  it('moves up when a reading improves, and never down', () => {
    const before = index(readings({ 'stability.passRate': 95 }));
    const after = index(readings({ 'stability.passRate': 99 }));
    const stabilityBefore = before.dimensions.find((d) => d.dimension === 'stability');
    const stabilityAfter = after.dimensions.find((d) => d.dimension === 'stability');
    expect(stabilityAfter?.score ?? 0).toBeGreaterThan(stabilityBefore?.score ?? 0);
    expect(after.composite ?? 0).toBeGreaterThan(before.composite ?? 0);
  });

  it('reports a previous-window delta for a dimension and the composite', () => {
    const current = index(readings(), readings({ 'stability.passRate': 90 }));
    const stability = current.dimensions.find((dimension) => dimension.dimension === 'stability');
    expect(stability?.delta ?? 0).toBeGreaterThan(0);
    expect(current.delta ?? 0).toBeGreaterThan(0);
  });

  it('returns at most three drivers and points the action at the largest gap', () => {
    const result = index(readings({ 'security.openCritical': 8 }));
    expect(result.drivers.length).toBeLessThanOrEqual(3);
    expect(result.drivers.some((driver) => driver.dimension === 'security')).toBe(true);
    expect(result.suggestedAction?.dimension).toBe('security');
    expect(result.suggestedAction?.action).toMatch(/critical/iu);
  });

  it('treats every reading as unknown when the window carried none', () => {
    const empty = index([]);
    expect(empty.composite).toBeNull();
    expect(empty.confidence).toBe(0);
    expect(empty.unavailable).toEqual([...QUALITY_DIMENSIONS]);
    expect(empty.dimensions.every((dimension) => dimension.score === null)).toBe(true);
  });

  it('refuses a negative or non-finite weight rather than guessing', () => {
    expect(() => qualityIndex({ readings: readings(), weights: { stability: -1 } })).toThrow(
      /weight/iu,
    );
    expect(() =>
      qualityIndex({ readings: readings(), weights: { stability: Number.POSITIVE_INFINITY } }),
    ).toThrow(/weight/iu);
  });

  it('reports no composite, drivers or action when every dimension has no weight', () => {
    const result = qualityIndex({
      readings: readings(),
      weights: {
        stability: 0,
        speed: 0,
        confidence: 0,
        security: 0,
        cleanliness: 0,
        delivery: 0,
      },
    });
    expect(result.composite).toBeNull();
    expect(result.confidence).toBe(0);
    expect(result.drivers).toEqual([]);
    expect(result.suggestedAction).toBeNull();
  });

  it('scores a non-finite reading as zero rather than as a pass', () => {
    const result = index(readings({ 'stability.passRate': Number.POSITIVE_INFINITY }));
    const stability = result.dimensions.find((dimension) => dimension.dimension === 'stability');
    const passRate = stability?.readings.find((reading) => reading.key === 'stability.passRate');
    expect(passRate?.score).toBe(0);
    expect(stability?.score).not.toBe(100);
  });

  it('is deterministic for the same input', () => {
    const first = index(readings());
    const second = index(readings());
    expect(second).toEqual(first);
  });
});
