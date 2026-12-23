import { describe, expect, it } from 'vitest';
import { computeTco, type TcoInputs } from './tco.js';

const base: TcoInputs = {
  executionsPerMonth: 5000,
  minutesPerExecution: 4,
  runnerMinuteUsd: 0.02,
  storageGb: 200,
  storageGbMonthUsd: 0.1,
  seats: 20,
  aiTokensPerMonth: 10_000_000,
  aiUsdPerMillionTokens: 1.5,
  fixedMonthlyUsd: 150,
  managedPerSeatUsd: 25,
  managedPerExecutionUsd: 0.04,
};

describe('TCO calculator', () => {
  it('computes self-hosted, managed, monthly and annual totals to the cent', () => {
    const result = computeTco(base);
    expect(result.selfHosted).toEqual({
      computeUsd: 400,
      storageUsd: 20,
      aiUsd: 15,
      fixedUsd: 150,
      totalUsd: 585,
    });
    expect(result.managed).toEqual({ seatsUsd: 500, executionsUsd: 200, totalUsd: 700 });
    expect(result.cheaper).toBe('self-hosted');
    expect(result.monthlyDifferenceUsd).toBe(115);
    expect(result.annualDifferenceUsd).toBe(1380);
    expect(result.inputs).toEqual(base);
    expect(result.inputs).not.toBe(base);
  });

  it('names managed as cheaper when the execution volume crosses over', () => {
    const result = computeTco({ ...base, executionsPerMonth: 20_000, runnerMinuteUsd: 0.05 });
    expect(result.managed.totalUsd).toBe(1300);
    expect(result.selfHosted.totalUsd).toBe(4185);
    expect(result.cheaper).toBe('managed');
  });

  it('reports equality and accepts an empty month', () => {
    const equal = computeTco({
      ...base,
      executionsPerMonth: 0,
      seats: 0,
      storageGb: 0,
      aiTokensPerMonth: 0,
      fixedMonthlyUsd: 0,
    });
    expect(equal.cheaper).toBe('equal');
    expect(equal.monthlyDifferenceUsd).toBe(0);
  });

  it('refuses negative or non-finite inputs instead of producing a negative cost', () => {
    expect(() => computeTco({ ...base, seats: -1 })).toThrow(/seats/u);
    expect(() => computeTco({ ...base, aiTokensPerMonth: Number.NaN })).toThrow(
      /aiTokensPerMonth/u,
    );
    expect(() => computeTco({ ...base, runnerMinuteUsd: Number.POSITIVE_INFINITY })).toThrow(
      /runnerMinuteUsd/u,
    );
  });
});
