import { describe, expect, it } from 'vitest';
import type { CampaignChild } from '@lupin/shared-contracts';
import { aggregateCampaign, campaignChildVerdict } from './campaign.js';

const planned = [
  { suite: 'unit', commandId: 'unit' },
  { suite: 'e2e', commandId: 'e2e' },
] as const;

const child = (overrides: Partial<CampaignChild> & { commandId: string }): CampaignChild => ({
  suite: 'unit',
  runId: 'run-1',
  status: 'passed',
  verdict: 'passed',
  ...overrides,
});

describe('aggregateCampaign', () => {
  it('passes only when every planned child passed', () => {
    expect(
      aggregateCampaign(planned, [child({ commandId: 'unit' }), child({ commandId: 'e2e' })]),
    ).toEqual({ verdict: 'passed', reason: null });
  });

  it('fails when any child failed, even while the rest run', () => {
    const result = aggregateCampaign(planned, [
      child({ commandId: 'unit', verdict: 'failed', status: 'failed' }),
      child({ commandId: 'e2e', verdict: 'running', status: 'running' }),
    ]);
    expect(result.verdict).toBe('failed');
    expect(result.reason).toMatch(/unit/u);
  });

  it('is unknown when a planned suite has no run', () => {
    const result = aggregateCampaign(planned, [child({ commandId: 'unit' })]);
    expect(result.verdict).toBe('unknown');
    expect(result.reason).toMatch(/e2e/u);
  });

  it('is unknown when a child has no verdict, never passed', () => {
    const result = aggregateCampaign(planned, [
      child({ commandId: 'unit' }),
      child({ commandId: 'e2e', verdict: null, status: 'unknown' }),
    ]);
    expect(result.verdict).toBe('unknown');
  });

  it('is running while a child is active and none failed', () => {
    const result = aggregateCampaign(planned, [
      child({ commandId: 'unit' }),
      child({ commandId: 'e2e', verdict: 'running', status: 'running' }),
    ]);
    expect(result.verdict).toBe('running');
  });

  it('reads the run status when a verdict is absent', () => {
    expect(
      aggregateCampaign(planned, [
        child({ commandId: 'unit', verdict: null, status: 'passed' }),
        child({ commandId: 'e2e', verdict: null, status: 'failed' }),
      ]).verdict,
    ).toBe('failed');
  });

  it('reads every run status the database can store, including interrupted', () => {
    expect(campaignChildVerdict('running')).toBe('running');
    expect(campaignChildVerdict('passed')).toBe('passed');
    expect(campaignChildVerdict('failed')).toBe('failed');
    expect(campaignChildVerdict('interrupted')).toBe('failed');
    expect(campaignChildVerdict(null)).toBeNull();
  });

  it('refuses an empty plan', () => {
    expect(() => aggregateCampaign([], [])).toThrow(/empty plan/u);
  });
});
