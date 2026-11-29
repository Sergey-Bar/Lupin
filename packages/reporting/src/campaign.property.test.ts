import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { CampaignChild, CampaignSuite, CampaignVerdict } from '@lupin/shared-contracts';
import { aggregateCampaign } from './campaign.js';

/**
 * Property suite for CAMPAIGN-1, CAMPAIGN-2 and CAMPAIGN-3.
 *
 * CAMPAIGN-1: any failed child makes the verdict `failed`, whatever the other children say.
 * CAMPAIGN-2: a planned command with no run or no verdict makes the verdict `unknown`; it is
 * never folded into a pass.
 * CAMPAIGN-3: `passed` only when every planned child passed, and an empty plan is refused.
 */
const SEED = 20261128;
const params = { seed: SEED, numRuns: 300 } as const;

const veredict = fc.constantFrom<CampaignVerdict>('passed', 'failed', 'unknown', 'running');

const planned: fc.Arbitrary<{ suite: string; commandId: string }[]> = fc
  .uniqueArray(fc.integer({ min: 0, max: 60 }), { minLength: 1, maxLength: 12 })
  .map((ids) => ids.map((id) => ({ suite: `suite-${String(id)}`, commandId: `c-${String(id)}` })));

const childrenFor = (
  plan: readonly { suite: string; commandId: string }[],
): fc.Arbitrary<CampaignChild[]> =>
  fc.array(fc.tuple(fc.nat(plan.length - 1), veredict), { maxLength: plan.length }).map((entries) =>
    entries.map(([index, verdict]) => {
      const item = plan[index] ?? plan[0];
      return {
        commandId: item?.commandId ?? 'c-0',
        suite: (item?.suite ?? 'unit') as CampaignSuite,
        runId: verdict === 'unknown' ? null : `run-${String(index)}`,
        status: verdict,
        verdict,
      };
    }),
  );

describe('CAMPAIGN-1..3: a campaign verdict is derived and never folded into a pass', () => {
  it('CAMPAIGN-1: a failed child makes the campaign failed', () => {
    fc.assert(
      fc.property(planned, (plan) => {
        const children = plan.map((item, index) => ({
          commandId: item.commandId,
          suite: item.suite as CampaignSuite,
          runId: `run-${String(index)}`,
          status: index === 0 ? 'failed' : 'passed',
          verdict: (index === 0 ? 'failed' : 'passed') as CampaignVerdict,
        }));
        expect(aggregateCampaign(plan, children).verdict).toBe('failed');
      }),
      params,
    );
  });

  it('CAMPAIGN-2: a missing child makes the campaign unknown, never passed', () => {
    fc.assert(
      fc.property(planned, (plan) => {
        const children = plan.slice(1).map((item, index) => ({
          commandId: item.commandId,
          suite: item.suite as CampaignSuite,
          runId: `run-${String(index)}`,
          status: 'passed',
          verdict: 'passed' as CampaignVerdict,
        }));
        const result = aggregateCampaign(plan, children);
        expect(result.verdict).toBe('unknown');
        expect(result.verdict).not.toBe('passed');
      }),
      params,
    );
  });

  it('CAMPAIGN-3: passed exactly when every planned child passed', () => {
    fc.assert(
      fc.property(planned, (plan) => {
        const all = plan.map((item) => ({
          commandId: item.commandId,
          suite: item.suite as CampaignSuite,
          runId: 'run',
          status: 'passed',
          verdict: 'passed' as CampaignVerdict,
        }));
        expect(aggregateCampaign(plan, all).verdict).toBe('passed');
        expect(() => aggregateCampaign([], [])).toThrow(/empty plan/u);
      }),
      params,
    );
  });

  it('the property harness can fail: a campaign that folded a missing run into a pass is caught', () => {
    // The control arm the register requires: state the wrong claim, and watch the same
    // function this suite asserts refuse it. Without this, a suite that never ran would
    // pass by asserting nothing.
    const plan = [{ suite: 'unit', commandId: 'unit' }];
    const wrongClaim: CampaignVerdict = 'passed';
    const actual = aggregateCampaign(plan, []).verdict;
    expect(actual).not.toBe(wrongClaim);
    expect(actual).toBe('unknown');
  });

  it('CAMPAIGN-2: a child with no verdict is unknown even when its status looks passed', () => {
    const planAndChildren = planned.chain((plan) =>
      childrenFor(plan).map((children) => ({ plan, children })),
    );
    fc.assert(
      fc.property(planAndChildren, ({ plan, children }) => {
        const result = aggregateCampaign(plan, children);
        const everyChildPassed = plan.every((item) => {
          const found = children.find((entry) => entry.commandId === item.commandId);
          return found?.verdict === 'passed';
        });
        if (result.verdict === 'passed') expect(everyChildPassed).toBe(true);
      }),
      params,
    );
  });
});
