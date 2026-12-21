import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CaseDetail } from '@lupin/shared-contracts';
import { CaseDetailView } from './CaseDetailView.js';

const CASE_ID = '00000000-0000-4000-8000-0000000000a1';

const DETAIL: CaseDetail = {
  case: {
    id: CASE_ID,
    suiteId: null,
    title: 'Checkout with a valid card',
    steps: [{ action: 'Open checkout' }, { action: 'Pay', expected: 'a receipt' }],
    expected: 'the order is placed',
    priority: 'high',
    type: 'smoke',
    status: 'active',
    owner: 'qa',
    tags: ['checkout'],
    customFields: {},
    workflowState: null,
    version: 2,
    deletedAt: null,
  },
  history: [
    {
      version: 2,
      changedBy: 'operator',
      changedAt: '2026-12-12T00:00:00.000Z',
      diff: [{ field: 'title', before: 'Old title', after: 'Checkout with a valid card' }],
    },
    {
      version: 1,
      changedBy: null,
      changedAt: '2026-12-11T00:00:00.000Z',
      diff: [],
    },
  ],
  automationLinks: [{ testStableId: 'checkout.spec.ts::valid-card' }],
};

const load = (value: CaseDetail | null) => async () => value;

describe('the case detail', () => {
  it('shows the steps, expectation, automated link and every version', async () => {
    render(<CaseDetailView caseId={CASE_ID} load={load(DETAIL)} />);
    expect(await screen.findByTestId('case-detail-page')).toBeTruthy();
    const steps = screen.getByTestId('case-steps').textContent ?? '';
    expect(steps).toContain('Open checkout');
    expect(steps).toContain('a receipt');
    expect(steps).toContain('the order is placed');
    expect(screen.getByTestId('case-automation').textContent).toContain(
      'checkout.spec.ts::valid-card',
    );
    const history = screen.getByTestId('case-history').textContent ?? '';
    expect(history).toContain('Version 2');
    expect(history).toContain('Version 1');
    expect(history).toContain('changed title');
  });

  it('says a case has no automated link rather than showing an empty section', async () => {
    render(<CaseDetailView caseId={CASE_ID} load={load({ ...DETAIL, automationLinks: [] })} />);
    expect((await screen.findByTestId('case-automation')).textContent).toContain(
      'No automated test is linked',
    );
  });

  it('says it could not read the case rather than drawing an empty one', async () => {
    render(
      <CaseDetailView
        caseId={CASE_ID}
        load={async () => {
          throw new Error('the API is down');
        }}
      />,
    );
    expect((await screen.findByTestId('case-detail-unread')).textContent).toContain(
      'the API is down',
    );
  });
});

describe('a deleted case with no steps', () => {
  it('keeps showing the case and says it has no steps', async () => {
    render(
      <CaseDetailView
        caseId={CASE_ID}
        load={load({
          ...DETAIL,
          case: {
            ...DETAIL.case,
            steps: [],
            owner: 'qa',
            deletedAt: '2026-12-13T00:00:00.000Z',
          },
        })}
      />,
    );
    expect((await screen.findByTestId('case-detail-page')).textContent).toContain(
      'deleted 2026-12-13',
    );
    expect(screen.getByTestId('case-steps').textContent).toContain('no steps yet');
  });
});
