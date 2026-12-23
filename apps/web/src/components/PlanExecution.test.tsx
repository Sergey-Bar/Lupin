import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ManualResultView, ManualRunView, PlanDetail } from '@lupin/shared-contracts';
import { PlanExecution, type PlanExecutionSource } from './PlanExecution.js';

const CASE_ID = '00000000-0000-4000-8000-0000000000a1';
const PLAN_ID = '00000000-0000-4000-8000-0000000000b1';
const RUN_ID = '00000000-0000-4000-8000-0000000000d1';

const PLAN: PlanDetail = {
  plan: { id: PLAN_ID, name: 'Release 6.0', release: '6.0', status: 'active' },
  cases: [
    {
      id: CASE_ID,
      suiteId: null,
      title: 'Checkout with a valid card',
      steps: [{ action: 'Open checkout' }],
      expected: null,
      priority: 'high',
      type: 'smoke',
      status: 'active',
      owner: null,
      tags: [],
      customFields: {},
      workflowState: null,
      version: 1,
      deletedAt: null,
    },
  ],
};

const RUN: ManualRunView = {
  id: RUN_ID,
  planId: PLAN_ID,
  name: 'Wednesday',
  status: 'in_progress',
};
const RESULT: ManualResultView = {
  id: '00000000-0000-4000-8000-0000000000e1',
  runId: RUN_ID,
  caseId: CASE_ID,
  status: 'passed',
  notes: null,
  executedAt: '2026-12-13T00:00:00.000Z',
};

function source(overrides: Partial<PlanExecutionSource> = {}): PlanExecutionSource {
  return {
    load: async () => PLAN,
    start: async () => RUN,
    record: async () => RESULT,
    ...overrides,
  };
}

describe('plan execution', () => {
  it('starts a run and records a passed case from what the server returned', async () => {
    const record = vi.fn(async () => RESULT);
    render(<PlanExecution planId={PLAN_ID} source={source({ record })} />);
    expect(await screen.findByTestId('plan-execution-page')).toBeTruthy();
    expect(screen.getByText('not run')).toBeTruthy();

    fireEvent.click(screen.getByTestId('plan-start-run'));
    await waitFor(() => expect(screen.getByTestId('plan-run-status')).toBeTruthy());
    expect(screen.getByTestId('plan-run-status').textContent).toContain('in_progress');

    fireEvent.click(screen.getByTestId(`plan-result-${CASE_ID}-passed`));
    await waitFor(() => expect(record).toHaveBeenCalledWith(RUN_ID, CASE_ID, 'passed'));
    await waitFor(() =>
      expect(screen.getByTestId(`plan-case-status-${CASE_ID}`).textContent).toBe('passed'),
    );
  });

  it('shows a failure to start the run instead of pretending it started', async () => {
    render(
      <PlanExecution
        planId={PLAN_ID}
        source={source({
          start: async () => {
            throw new Error('the operator guard refused');
          },
        })}
      />,
    );
    fireEvent.click(await screen.findByTestId('plan-start-run'));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'the operator guard refused',
    );
    expect(screen.queryByTestId('plan-run-status')).toBeNull();
  });

  it('does not offer outcome buttons before a run exists', async () => {
    render(<PlanExecution planId={PLAN_ID} source={source()} />);
    await screen.findByTestId('plan-execution-page');
    expect(screen.queryByTestId(`plan-result-${CASE_ID}-passed`)).toBeNull();
  });
});

describe('plan execution edge states', () => {
  it('says it could not read the plan rather than drawing an empty one', async () => {
    render(
      <PlanExecution
        planId={PLAN_ID}
        source={source({
          load: async () => {
            throw new Error('the API is down');
          },
        })}
      />,
    );
    expect((await screen.findByTestId('plan-execution-unread')).textContent).toContain(
      'the API is down',
    );
  });

  it('says there is no such plan when the read returns nothing', async () => {
    render(<PlanExecution planId={PLAN_ID} source={source({ load: async () => null })} />);
    expect(await screen.findByTestId('plan-execution-empty')).toBeInTheDocument();
  });

  it('says the plan has no case', async () => {
    render(
      <PlanExecution
        planId={PLAN_ID}
        source={source({ load: async () => ({ ...PLAN, cases: [] }) })}
      />,
    );
    expect((await screen.findByText('This plan has no case yet.')).textContent).toContain(
      'no case',
    );
  });

  it('reports a failed record instead of showing a status that did not happen', async () => {
    render(
      <PlanExecution
        planId={PLAN_ID}
        source={source({
          record: async () => {
            throw new Error('the operator guard refused');
          },
        })}
      />,
    );
    fireEvent.click(await screen.findByTestId('plan-start-run'));
    await waitFor(() => expect(screen.getByTestId('plan-run-status')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId(`plan-result-${CASE_ID}-failed`));
    expect((await screen.findByRole('alert')).textContent).toContain('the operator guard refused');
    expect(screen.getByTestId(`plan-case-status-${CASE_ID}`).textContent).toBe('not run');
  });
});
