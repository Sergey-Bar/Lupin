import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DashboardView } from '@lupin/shared-contracts';
import { DashboardsList } from './DashboardsList.js';

const DASHBOARD: DashboardView = {
  id: '00000000-0000-4000-8000-0000000000a1',
  projectId: null,
  name: 'Release',
  slug: 'release',
  config: {
    widgets: [
      { id: 'w1', type: 'trend', title: 'Pass rate', metric: 'pass-rate' },
      { id: 'w2', type: 'markdown', title: 'Note', markdown: 'ship it' },
    ],
  },
  createdBy: null,
  createdAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T00:00:00.000Z',
};

describe('the dashboards list', () => {
  it('lists each dashboard with its slug and widget count', async () => {
    render(<DashboardsList load={async () => [DASHBOARD]} />);
    const list = (await screen.findByTestId('dashboards-list')).textContent ?? '';
    expect(screen.getByTestId('dashboards-page')).toBeTruthy();
    expect(list).toContain('Release');
    expect(list).toContain('release');
    expect(list).toContain('2 widget(s)');
  });

  it('says the workspace has no dashboard', async () => {
    render(<DashboardsList load={async () => []} />);
    expect(await screen.findByText(/No dashboard has been saved/u)).toBeInTheDocument();
  });

  it('says it could not read the dashboards rather than drawing none', async () => {
    render(
      <DashboardsList
        load={async () => {
          throw new Error('the API is down');
        }}
      />,
    );
    expect((await screen.findByTestId('dashboards-unread')).textContent).toContain(
      'the API is down',
    );
  });
});
