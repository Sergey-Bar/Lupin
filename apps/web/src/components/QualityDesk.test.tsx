import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { QualityDeskData } from '../lib/quality-desk-client.js';
import { QualityDesk } from './QualityDesk.js';

const REQUIREMENT_ID = '00000000-0000-4000-8000-0000000000c1';
const CASE_ID = '00000000-0000-4000-8000-0000000000a1';
const PLAN_ID = '00000000-0000-4000-8000-0000000000b1';
const SESSION_ID = '00000000-0000-4000-8000-0000000000d1';

const DESK: QualityDeskData = {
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
      owner: 'qa',
      tags: ['checkout'],
      customFields: {},
      workflowState: null,
      version: 1,
      deletedAt: null,
    },
  ],
  plans: [{ id: PLAN_ID, name: 'Release 6.0', release: '6.0', status: 'active' }],
  requirements: [
    {
      id: REQUIREMENT_ID,
      source: 'github',
      externalId: 'ISSUE-1',
      title: 'Checkout accepts a card',
      link: null,
    },
  ],
  sessions: [
    {
      id: SESSION_ID,
      charter: 'Break checkout with unusual cards',
      durationMinutes: 45,
      status: 'completed',
    },
  ],
  traceability: {
    requirements: [
      {
        id: REQUIREMENT_ID,
        source: 'github',
        externalId: 'ISSUE-1',
        title: 'Checkout accepts a card',
        link: null,
        cases: [
          {
            id: CASE_ID,
            title: 'Checkout with a valid card',
            status: 'active',
            deleted: false,
            latestResult: 'passed',
            automatedTests: ['checkout.spec.ts::valid-card'],
          },
        ],
      },
    ],
    gaps: {
      requirementsWithoutCases: [],
      casesWithoutRequirement: [],
      casesWithoutResult: [],
    },
  },
};

const load = (value: QualityDeskData | null) => async () => value;

describe('the Quality Desk screen', () => {
  it('shows the cases, the requirement traceability and the automated link', async () => {
    render(<QualityDesk load={load(DESK)} />);
    expect(await screen.findByTestId('quality-desk-page')).toBeTruthy();
    expect(screen.getByTestId('desk-cases').textContent).toContain('Checkout with a valid card');
    const matrix = screen.getByTestId('desk-traceability').textContent ?? '';
    expect(matrix).toContain('Checkout accepts a card');
    expect(matrix).toContain('passed');
    expect(matrix).toContain('checkout.spec.ts::valid-card');
    expect(screen.getByTestId('desk-gaps').textContent).toContain('0 requirement(s)');
  });

  it('shows the plans and exploratory sessions', async () => {
    render(<QualityDesk load={load(DESK)} />);
    expect(await screen.findByTestId('desk-plans')).toHaveProperty('textContent');
    expect(screen.getByTestId('desk-plans').textContent).toContain('Release 6.0');
    expect(screen.getByTestId('desk-exploratory').textContent).toContain('unusual cards');
    expect(screen.getByTestId('desk-exploratory').textContent).toContain('45 min');
  });

  it('names a requirement that no case covers instead of hiding the gap', async () => {
    render(
      <QualityDesk
        load={load({
          ...DESK,
          traceability: {
            requirements: [{ ...DESK.traceability.requirements[0]!, cases: [] }],
            gaps: {
              requirementsWithoutCases: [REQUIREMENT_ID],
              casesWithoutRequirement: [],
              casesWithoutResult: [],
            },
          },
        })}
      />,
    );
    expect((await screen.findByTestId('desk-traceability')).textContent).toContain(
      'No case covers this requirement',
    );
    expect(screen.getByTestId('desk-gaps').textContent).toContain('1 requirement(s)');
  });

  it('says it could not read the desk rather than drawing empty tables', async () => {
    render(
      <QualityDesk
        load={async () => {
          throw new Error('the API is down');
        }}
      />,
    );
    expect((await screen.findByTestId('quality-desk-unread')).textContent).toContain(
      'the API is down',
    );
  });
});

describe('an empty desk', () => {
  it('names every empty section instead of showing blank tables', async () => {
    render(
      <QualityDesk
        load={async () => ({
          ...DESK,
          cases: [],
          plans: [],
          requirements: [],
          sessions: [],
          traceability: {
            requirements: [],
            gaps: {
              requirementsWithoutCases: [],
              casesWithoutRequirement: [],
              casesWithoutResult: [],
            },
          },
        })}
      />,
    );
    expect((await screen.findByTestId('desk-cases')).textContent).toContain('No manual case');
    expect(screen.getByTestId('desk-traceability').textContent).toContain('No requirement');
    expect(screen.getByTestId('desk-plans').textContent).toContain('No test plan');
    expect(screen.getByTestId('desk-exploratory').textContent).toContain('No exploratory');
  });

  it('says no workspace is selected when the read returns nothing', async () => {
    render(<QualityDesk load={async () => null} />);
    expect(
      await screen.findByText('No workspace is selected, so there is no desk to read.'),
    ).toBeInTheDocument();
  });
});
