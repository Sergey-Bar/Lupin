import { describe, expect, it } from 'vitest';
import { performanceTrend, PERFORMANCE_MIN_SAMPLES } from './performance-trend.js';
import type { TestPerformanceObservation } from '@lupin/shared-contracts';

const at = (day: number): string => `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`;

const sample = (
  testId: string,
  day: number,
  durationMs: number,
  title?: string,
): TestPerformanceObservation => ({
  testId,
  occurredAt: at(day),
  durationMs,
  ...(title === undefined ? {} : { title }),
});

const five = (testId: string, dayBase: number, durations: readonly number[]) =>
  durations.map((duration, index) => sample(testId, dayBase + index, duration));

describe('test performance trends', () => {
  it('measures p50, p95 and p99 for the window', () => {
    const [row] = performanceTrend({
      current: five('checkout', 10, [100, 110, 120, 130, 1000]),
    });
    expect(row?.samples).toBe(5);
    expect(row?.p50Ms).toBe(120);
    expect(row?.p95Ms).toBe(1000);
    expect(row?.p99Ms).toBe(1000);
    expect(row?.title).toBe('checkout');
  });

  it('calls a regression only against the test own previous window', () => {
    const [row] = performanceTrend({
      current: five('checkout', 10, [100, 110, 120, 130, 1000]),
      previous: five('checkout', 1, [90, 95, 100, 105, 110]),
    });
    expect(row?.previousP95Ms).toBe(110);
    expect(row?.changeRatio).toBeCloseTo(1000 / 110, 2);
    expect(row?.regression).toBe(true);
  });

  it('does not call a regression without enough samples in either window', () => {
    const thinCurrent = performanceTrend({
      current: [sample('checkout', 10, 5000)],
      previous: five('checkout', 1, [90, 95, 100, 105, 110]),
    });
    expect(thinCurrent[0]?.changeRatio).toBeNull();
    expect(thinCurrent[0]?.regression).toBe(false);

    const thinPrevious = performanceTrend({
      current: five('checkout', 10, [100, 110, 120, 130, 1000]),
      previous: five('checkout', 1, [90, 95, 100, 105]).slice(0, PERFORMANCE_MIN_SAMPLES - 1),
    });
    expect(thinPrevious[0]?.changeRatio).toBeNull();
    expect(thinPrevious[0]?.regression).toBe(false);
  });

  it('does not call a small increase a regression', () => {
    const [row] = performanceTrend({
      current: five('checkout', 10, [100, 110, 120, 130, 140]),
      previous: five('checkout', 1, [95, 105, 115, 125, 135]),
    });
    expect(row?.regression).toBe(false);
  });

  it('ignores a missing or non-positive duration and keeps the last title', () => {
    const [row] = performanceTrend({
      current: [
        sample('checkout', 10, 0, 'first'),
        sample('checkout', 11, 0, 'last'),
        sample('checkout', 12, 100, 'last'),
      ],
    });
    expect(row?.samples).toBe(1);
    expect(row?.title).toBe('last');
  });

  it('lists the slowest test first', () => {
    const rows = performanceTrend({
      current: [
        ...five('fast', 10, [10, 11, 12, 13, 14]),
        ...five('slow', 10, [900, 950, 1000, 1010, 1100]),
      ],
    });
    expect(rows.map((row) => row.testId)).toEqual(['slow', 'fast']);
  });
});
