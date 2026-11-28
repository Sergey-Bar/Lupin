/// <reference types="vitest/globals" />
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { Campaign } from '@lupin/shared-contracts';
import { CampaignPage } from './campaign-page.js';
import { makeQa } from '../../test-utils.js';
import { runDetailPath } from '../../route-manifest.js';

function campaign(overrides: Partial<Campaign> = {}): Campaign {
  return {
    id: 'c-1',
    projectId: 'p-1',
    preset: 'tests',
    planned: [
      {
        suite: 'unit',
        commandId: 'unit',
        argv: ['vitest', 'run'],
        category: 'unit',
        evidence: 'package.json',
      },
      {
        suite: 'e2e',
        commandId: 'e2e',
        argv: ['playwright', 'test'],
        category: 'e2e',
        evidence: 'package.json',
      },
    ],
    children: [
      {
        commandId: 'unit',
        suite: 'unit',
        runId: 'run-1',
        status: 'failed',
        verdict: 'failed',
      },
      {
        commandId: 'e2e',
        suite: 'e2e',
        runId: 'run-2',
        status: 'passed',
        verdict: 'passed',
      },
    ],
    verdict: 'failed',
    reason: 'The suite unit failed.',
    startedAt: '2026-11-28T08:00:00.000Z',
    finishedAt: '2026-11-28T08:05:00.000Z',
    window: 'campaign',
    dataAge: null,
    ...overrides,
  };
}

function renderPage(qa = makeQa()) {
  const rootRoute = createRootRoute({ component: () => <CampaignPage id="c-1" qa={qa} /> });
  const router = createRouter({ routeTree: rootRoute });
  router.update({ history: createMemoryHistory({ initialEntries: ['/dashboard'] }) });
  return render(<RouterProvider router={router} />);
}

describe('the campaign page', () => {
  it('shows the one verdict, failed suites first, and links each child run', async () => {
    const qa = makeQa({ getCampaignById: vi.fn(async () => campaign()) });
    renderPage(qa);

    expect(await screen.findByText('The suite unit failed.')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('unit');
    expect(rows[0]).toHaveTextContent(/failed/iu);
    expect(rows[1]).toHaveTextContent('e2e');
    const links = screen.getAllByRole('link', { name: 'open' });
    expect(links[0]).toHaveAttribute('href', runDetailPath('run-1'));
    expect(screen.getByRole('button', { name: 'Retry failed' })).toBeInTheDocument();
  });

  it('says a suite with no run has no run, and never draws it as passed', async () => {
    const qa = makeQa({
      getCampaignById: vi.fn(async () =>
        campaign({
          children: [
            { commandId: 'unit', suite: 'unit', runId: null, status: null, verdict: null },
          ],
          verdict: 'unknown',
          reason: 'unit has no run or no verdict, so this campaign cannot pass.',
        }),
      ),
    });
    renderPage(qa);

    expect(await screen.findByText('no run')).toBeInTheDocument();
    expect(screen.getByText(/cannot pass/u)).toBeInTheDocument();
    expect(screen.queryByText('passed')).not.toBeInTheDocument();
  });

  it('shows a reading state, and a failure instead of an empty campaign', async () => {
    const slow = makeQa({ getCampaignById: vi.fn(() => new Promise<Campaign>(() => undefined)) });
    const first = renderPage(slow);
    expect(await screen.findByText(/Reading the campaign/u)).toBeInTheDocument();
    first.unmount();

    renderPage(
      makeQa({
        getCampaignById: vi.fn(async () => {
          throw new Error('campaigns offline');
        }),
      }),
    );
    expect(await screen.findByText('The campaign could not be read')).toBeInTheDocument();
    expect(screen.getByText('campaigns offline')).toBeInTheDocument();
  });

  it('says so when a campaign planned no suites', async () => {
    renderPage(
      makeQa({
        getCampaignById: vi.fn(async () => campaign({ planned: [], children: [] })),
      }),
    );
    expect(await screen.findByText('No suites')).toBeInTheDocument();
  });

  it('shows a retry failure rather than pretending a second campaign started', async () => {
    renderPage(
      makeQa({
        getCampaignById: vi.fn(async () => campaign()),
        startCampaign: vi.fn(async () => {
          throw new Error('no runner');
        }),
      }),
    );
    (await screen.findByRole('button', { name: 'Retry failed' })).click();
    expect(await screen.findByText('no runner')).toBeInTheDocument();
  });

  it('retries only the failed commands, through the same start route', async () => {
    const startCampaign = vi.fn(async () => campaign({ id: 'c-2', verdict: 'running' }));
    const qa = makeQa({
      getCampaignById: vi.fn(async () => campaign()),
      startCampaign,
    });
    renderPage(qa);

    (await screen.findByRole('button', { name: 'Retry failed' })).click();
    await waitFor(() =>
      expect(startCampaign).toHaveBeenCalledWith('p-1', {
        preset: 'tests',
        commandIds: ['unit'],
      }),
    );
  });
});
