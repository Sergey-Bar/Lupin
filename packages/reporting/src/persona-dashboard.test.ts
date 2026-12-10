import { describe, expect, it } from 'vitest';
import { PersonaDashboardSchema } from '@lupin/shared-contracts';
import { buildPersonaDashboard } from './persona-dashboard.js';
import { flakeCost } from './flake-cost.js';

const now = new Date('2026-12-10T00:00:00Z');

const none = {
  cockpit: null,
  readiness: null,
  pulse: null,
  flakeCost: null,
  changeRisk: null,
  repoHealth: null,
  testEffectiveness: null,
};

describe('the persona dashboard composition', () => {
  it('names every absent reading once, and the schema accepts the result', () => {
    const payload = buildPersonaDashboard('p1', now, none);
    expect(payload.missing.map((entry) => entry.reading)).toEqual([
      'cockpit',
      'readiness',
      'pulse',
      'flakeCost',
      'changeRisk',
      'repoHealth',
      'testEffectiveness',
    ]);
    expect(PersonaDashboardSchema.safeParse(payload).success).toBe(true);
  });

  it('keeps the reason the caller knows, and does not add a second one', () => {
    const payload = buildPersonaDashboard('p1', now, {
      ...none,
      missing: [{ reading: 'readiness', reason: 'no release policy is checked in' }],
    });
    expect(payload.missing.filter((entry) => entry.reading === 'readiness')).toEqual([
      { reading: 'readiness', reason: 'no release policy is checked in' },
    ]);
  });

  it('carries a computed reading through without touching it', () => {
    const readings = flakeCost([
      {
        testKey: 'suite > t',
        title: 't',
        runId: 'r1',
        commit: 'abc',
        status: 'flaky',
        retries: 1,
        durationMs: 10,
        runBlocked: false,
      },
    ]);
    const payload = buildPersonaDashboard(null, now, { ...none, flakeCost: readings });
    expect(payload.flakeCost).toBe(readings);
    expect(PersonaDashboardSchema.safeParse(payload).success).toBe(true);
  });

  it('declines a version this composition does not produce', () => {
    const payload = buildPersonaDashboard('p1', now, none);
    expect(PersonaDashboardSchema.safeParse({ ...payload, version: 2 }).success).toBe(false);
  });
});
