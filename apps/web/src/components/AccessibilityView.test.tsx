import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AccessibilitySummary } from '@lupin/shared-contracts';
import { AccessibilityView } from './AccessibilityView.js';

const SUMMARY: AccessibilitySummary = {
  branch: 'main',
  totals: { critical: 2, high: 1, medium: 0, low: 0, info: 0 },
  rows: [
    {
      ruleId: 'image-alt',
      severity: 'critical',
      path: 'http://x/index.html',
      open: 2,
      accepted: 0,
      suppressed: 0,
    },
    {
      ruleId: 'label',
      severity: 'high',
      path: null,
      open: 1,
      accepted: 1,
      suppressed: 0,
    },
  ],
};

const load = (value: AccessibilitySummary | null) => async () => value;

describe('the accessibility view', () => {
  it('shows the open totals and each rule with its counts', async () => {
    render(<AccessibilityView source={load(SUMMARY)} projectId="p-1" />);
    expect(await screen.findByTestId('accessibility-page')).toBeTruthy();
    expect(screen.getByTestId('accessibility-total-critical').textContent).toContain('2');
    expect(screen.getByTestId('accessibility-total-high').textContent).toContain('1');
    const alt = screen.getByTestId('accessibility-row-image-alt').textContent ?? '';
    expect(alt).toContain('critical');
    expect(alt).toContain('http://x/index.html');
    expect(alt).toContain('2');
    // open 1, accepted 1, suppressed 0\n    expect(screen.getByTestId('accessibility-row-label').textContent).toContain('110');
  });

  it('says no finding is recorded rather than drawing an empty table', async () => {
    render(
      <AccessibilityView
        source={load({ branch: 'main', totals: SUMMARY.totals, rows: [] })}
        projectId="p-1"
      />,
    );
    expect(await screen.findByText(/No accessibility finding/u)).toBeInTheDocument();
  });

  it('asks for a project when the read returns nothing', async () => {
    render(<AccessibilityView source={load(null)} projectId={undefined} />);
    expect(await screen.findByTestId('accessibility-empty')).toBeInTheDocument();
  });

  it('says it could not read the findings rather than drawing zeros', async () => {
    render(
      <AccessibilityView
        source={async () => {
          throw new Error('the API is down');
        }}
        projectId="p-1"
      />,
    );
    expect((await screen.findByTestId('accessibility-unread')).textContent).toContain(
      'the API is down',
    );
  });
});
