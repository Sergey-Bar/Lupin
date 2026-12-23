import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DashboardView } from '@lupin/shared-contracts';
import { DashboardViewPage } from './DashboardViewPage.js';

const DASHBOARD: DashboardView = {
  id: '00000000-0000-4000-8000-0000000000a1',
  projectId: null,
  name: 'Release',
  slug: 'release',
  config: {
    widgets: [
      { id: 'w1', type: 'trend', title: 'Pass rate', metric: 'pass-rate' },
      { id: 'w2', type: 'markdown', title: 'Note', markdown: 'ship it on Friday' },
    ],
  },
  createdBy: null,
  createdAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T00:00:00.000Z',
};

const load = (value: DashboardView | null) => async () => value;

describe('one dashboard', () => {
  it('renders a markdown widget and links a metric widget to its metric page', async () => {
    render(<DashboardViewPage dashboardId={DASHBOARD.id} load={load(DASHBOARD)} />);
    expect(await screen.findByTestId('dashboard-view-page')).toBeTruthy();
    expect(screen.getByTestId('dashboard-widget-w2').textContent).toContain('ship it on Friday');
    const link = screen.getByRole('link', { name: 'pass-rate' });
    expect(link.getAttribute('href')).toBe('/dashboard/metric/pass-rate');
  });

  it('says a dashboard has no widget', async () => {
    render(
      <DashboardViewPage
        dashboardId={DASHBOARD.id}
        load={load({ ...DASHBOARD, config: { widgets: [] } })}
      />,
    );
    expect(await screen.findByText(/This dashboard has no widget/u)).toBeInTheDocument();
  });

  it('says it could not read the dashboard', async () => {
    render(
      <DashboardViewPage
        dashboardId={DASHBOARD.id}
        load={async () => {
          throw new Error('the API is down');
        }}
      />,
    );
    expect((await screen.findByTestId('dashboard-unread')).textContent).toContain(
      'the API is down',
    );
  });
});
