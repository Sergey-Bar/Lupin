import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { RunsListPage, runAreaItems, runVerdict } from './index.js';
import { makeApi, makeQa, makeReadiness, makeRun, TEST_PROJECT } from '../../test-utils.js';
import { failureTitle as failureTitleFor } from '../../lib/attention.js';
import type { ApiClient } from '../../lib/api.js';
import type { QaClient } from '../../lib/qa-client.js';
import { expectOnePrimary } from '../../test-utils.js';

/**
 * Rendered inside a real router, because the page hosts `RecentRuns` and that renders
 * a TanStack `<Link>`. A `<Link>` outside a `RouterProvider` throws, so a bare
 * `render(<RunsListPage/>)` would be testing a component that cannot legally be
 * rendered on its own — a failure nobody can read. `MemoryRouter` from `router.ts`
 * is not usable here because it renders the route tree and **ignores children**.
 */
function renderRunsPage(api: ApiClient, qa: QaClient = makeQa()): void {
  const rootRoute = createRootRoute({ component: () => <RunsListPage api={api} qa={qa} /> });
  const router = createRouter({ routeTree: rootRoute });
  router.update({ history: createMemoryHistory({ initialEntries: ['/dashboard/runs'] }) });
  render(<RouterProvider router={router} />);
}

const passedRun = makeRun({
  id: 'run-abc12345',
  projectId: 'lupin',
  phase: 'complete',
  outcome: 'passed',
  createdAt: '2026-05-26T10:00:00.000Z',
  summary: {
    total: 20,
    passed: 20,
    failed: 0,
    flaky: 0,
    skipped: 0,
    blocked: 0,
    unknown: 0,
    durationMs: 3_000,
  },
});

const failedRun = makeRun({
  id: 'run-def67890',
  projectId: 'dashboard',
  phase: 'complete',
  outcome: 'failed',
  createdAt: '2026-05-26T09:00:00.000Z',
  summary: {
    total: 15,
    passed: 10,
    failed: 5,
    flaky: 0,
    skipped: 0,
    blocked: 0,
    unknown: 0,
    durationMs: 5_000,
  },
});

describe('runAreaItems', () => {
  it('draws at most one solid primary button on the screen', async () => {
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue([failedRun]) }));
    await waitFor(() => expect(screen.getByTestId('area-runs')).toBeInTheDocument());
    expect(expectOnePrimary(document.body).length).toBeLessThanOrEqual(1);
  });

  const now = new Date('2026-05-26T12:00:00.000Z');
  const retryRun = vi.fn(async () => makeRun({ id: 'again' }));

  it('asks about a branch only while its newest run is red, and retries just what broke', async () => {
    const red = makeRun({
      id: 'red-new',
      branch: 'feat/pay',
      outcome: 'failed',
      createdAt: '2026-05-26T11:00:00.000Z',
      summary: { ...failedRun.summary, failed: 2 },
      tests: [
        { id: 't1', title: 'pays', status: 'failed' },
        { id: 't2', title: 'ships', status: 'passed' },
      ] as never,
    });
    const olderRed = makeRun({
      id: 'red-old',
      branch: 'feat/pay',
      outcome: 'failed',
      createdAt: '2026-05-26T10:00:00.000Z',
    });
    const fixed = makeRun({
      id: 'fixed',
      branch: 'main',
      outcome: 'passed',
      createdAt: '2026-05-26T11:30:00.000Z',
    });
    const brokeBefore = makeRun({
      id: 'broke-before',
      branch: 'main',
      outcome: 'failed',
      createdAt: '2026-05-26T09:00:00.000Z',
    });
    const items = runAreaItems([olderRed, fixed, brokeBefore, red], { retryRun }, now);
    expect(items.map((item) => item.id)).toEqual(['run-red-new']);
    expect(items[0]?.title).toBe('2 tests failing on feat/pay');
    expect(items[0]?.detail).toBe('Latest run on this branch');
    expect(items[0]?.action.label).toBe('Retry the failed test');
    if (!('run' in items[0]!.action)) throw new Error('expected an action Lupin takes');
    expect(items[0]?.evidence?.to).toBe('/dashboard/runs/red-new');
    await expect(items[0]!.action.run()).resolves.toEqual({ to: '/dashboard/runs/again' });
    expect(retryRun).toHaveBeenCalledWith('red-new', undefined, { scope: 'failed' });
  });

  it('names a run that has been going for over an hour as worth a look', () => {
    const stuck = makeRun({
      id: 'stuck',
      branch: 'main',
      phase: 'running',
      outcome: null,
      startedAt: '2026-05-26T10:00:00.000Z',
    });
    const items = runAreaItems([stuck], { retryRun }, now);
    expect(items[0]).toMatchObject({ tone: 'warn', action: { to: '/dashboard/runs/stuck' } });
  });

  it('retries the whole run when it listed no tests, and words a branchless stuck run by its suite', async () => {
    const red = makeRun({ id: 'red-bare', branch: 'main', outcome: 'blocked', tests: [] });
    const stuck = makeRun({
      id: 'stuck-suite',
      branch: null,
      suite: 'nightly',
      phase: 'running',
      outcome: null,
      startedAt: '2026-05-26T10:00:00.000Z',
    });
    const items = runAreaItems([red, stuck], { retryRun }, now);
    expect(items.map((item) => item.title)).toEqual([
      'main is failing',
      'nightly has been running over an hour',
    ]);
    expect(items[0]?.action.label).toBe('Retry now');
    if (!('run' in items[0]!.action)) throw new Error('expected an action Lupin takes');
    await items[0]!.action.run();
    expect(retryRun).toHaveBeenCalledWith('red-bare', undefined, { scope: 'all' });
  });

  it('judges a branch by its newest finished run, so a queued or cancelled retry hides nothing', () => {
    const red = makeRun({
      id: 'red',
      branch: 'main',
      phase: 'complete',
      outcome: 'failed',
      createdAt: '2026-05-26T09:00:00.000Z',
    });
    const queued = makeRun({
      id: 'queued',
      branch: 'main',
      phase: 'queued',
      outcome: null,
      createdAt: '2026-05-26T11:00:00.000Z',
    });
    const cancelled = makeRun({
      id: 'cancelled',
      branch: 'main',
      phase: 'cancelled',
      outcome: 'cancelled',
      createdAt: '2026-05-26T10:00:00.000Z',
    });
    const items = runAreaItems([queued, cancelled, red], { retryRun }, now);
    expect(items.map((item) => item.id)).toEqual(['run-red']);
  });

  it("finds a branch's newest run by when it started, not by when its report was uploaded", () => {
    // The green report was sent first but ran last: main is green, whatever the upload order.
    const green = makeRun({
      id: 'green',
      outcome: 'passed',
      createdAt: '2026-05-26T11:00:00.000Z',
      startedAt: '2026-05-26T10:30:00.000Z',
    });
    const red = makeRun({
      id: 'red',
      outcome: 'failed',
      createdAt: '2026-05-26T11:00:01.000Z',
      startedAt: '2026-05-26T09:30:00.000Z',
    });
    expect(runAreaItems([red, green], { retryRun }, now)).toEqual([]);
  });

  it('says how many branches are red, or that every branch is green', () => {
    expect(runVerdict(0)).toBe('The newest run on every branch passed.');
    expect(runVerdict(1)).toBe('One branch needs you.');
    expect(runVerdict(3)).toBe('3 branches need you.');
  });
});

describe('RunsListPage', () => {
  it('leads with what needs doing, then every run in the open, never behind a fold', async () => {
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue([failedRun]) }));
    await waitFor(() => expect(screen.getByTestId('area-runs')).toBeInTheDocument());
    // The band's word is the release verdict (the fixture's Caution), never a second judgement.
    const hero = await screen.findByRole('region', { name: 'Caution' });
    // The red run leads the band with the retry; it is not repeated as a card below.
    expect(hero).toHaveTextContent(failureTitleFor(failedRun));
    expect(screen.queryByTestId(`area-item-run-${failedRun.id}`)).toBeNull();
    expect(screen.queryByTestId('area-details')).toBeNull();
    expect(screen.getByRole('region', { name: 'Every run' })).toContainElement(
      screen.getByTestId(`run-row-${failedRun.id}`),
    );
  });

  it('badges a partial, an unknown and a cancelled outcome without calling any of them a pass', async () => {
    const runs = (['partial', 'unknown', 'cancelled'] as const).map((outcome, index) =>
      makeRun({
        id: `run-${outcome}`,
        branch: `b-${String(index)}`,
        phase: 'complete',
        outcome,
      }),
    );
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue(runs) }));
    await waitFor(() => expect(screen.getByTestId('run-outcome-run-partial')).toBeInTheDocument());
    expect(screen.getByTestId('run-outcome-run-partial')).toHaveTextContent('Partial');
    expect(screen.getByTestId('run-outcome-run-unknown')).toHaveTextContent('Unknown');
    expect(screen.getByTestId('run-outcome-run-cancelled')).toHaveTextContent('Cancelled');
  });

  it('renders loading state initially', async () => {
    const api = makeApi({
      getRuns: vi.fn(() => new Promise<ReturnType<typeof makeRun>[]>(() => undefined)),
    });
    renderRunsPage(api);
    // Awaited, not synchronous: `RouterProvider` renders the route on a tick after
    // mount, so the first paint is the router's own loading state rather than the
    // page's. Asserting immediately would pass or fail on scheduler timing.
    await waitFor(() => expect(screen.getByTestId('runs-list-loading')).toBeInTheDocument());
  });

  it('describes the page in its subtitle, and shows the live state as a dot and a word beside the action', async () => {
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue([passedRun]) }));
    await waitFor(() => expect(screen.getByTestId('runs-list-page')).toBeInTheDocument());
    const header = screen.getByRole('banner');
    expect(header).toHaveTextContent('All projects · All branches · Every run, newest first.');
    expect(header).not.toHaveTextContent('Live stream');
    const live = screen.getByTestId('runs-live-state');
    expect(live).toHaveTextContent(/^(Live|Reconnecting)$/u);
    expect(live.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('renders error state when fetch fails', async () => {
    const api = makeApi({ getRuns: vi.fn().mockRejectedValue(new Error('Network error')) });
    renderRunsPage(api);
    await waitFor(() => expect(screen.getByTestId('runs-list-error')).toBeInTheDocument());
    expect(screen.getByText('Network error')).toBeInTheDocument();
  });

  it('loads the runs again when the retry button is pressed', async () => {
    const getRuns = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValue([passedRun]);
    renderRunsPage(makeApi({ getRuns }));
    const retry = await screen.findByRole('button', { name: 'Try loading runs again' });
    // The page also polls and refetches on events, so the click is measured on its own:
    // it must start a request then and there, not leave the next poll to do it.
    const before = getRuns.mock.calls.length;
    fireEvent.click(retry);
    expect(getRuns).toHaveBeenCalledTimes(before + 1);
    await waitFor(() => expect(screen.queryByTestId('runs-list-error')).not.toBeInTheDocument());
  });

  it('renders empty state without claiming a passing release', async () => {
    renderRunsPage(makeApi());
    await waitFor(() => expect(screen.getByTestId('runs-list-empty')).toBeInTheDocument());
    expect(screen.getByTestId('runs-list-empty')).toHaveTextContent('No execution evidence');
  });

  it('renders canonical run phase and outcome with statistics', async () => {
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue([passedRun, failedRun]) }));
    await waitFor(() => expect(screen.getByTestId('runs-list-page')).toBeInTheDocument());
    expect(screen.getByTestId('run-row-run-abc12345')).toBeInTheDocument();
    expect(screen.getByTestId('run-row-run-def67890')).toBeInTheDocument();
    expect(screen.getByTestId('run-outcome-run-abc12345')).toHaveTextContent('Passed');
    expect(screen.getByTestId('run-outcome-run-def67890')).toHaveTextContent('Failed');
    expect(screen.getByTestId('stat-total')).toHaveTextContent('2');
    expect(screen.getByTestId('stat-passed')).toHaveTextContent('1');
    expect(screen.getByTestId('stat-failed')).toHaveTextContent('1');
    // The counts are said once, in the status band, and the run table has the page to itself:
    // no tile row repeating them, no side column with a second run list.
    expect(screen.getByTestId('stat-failed').closest('section[data-verdict]')).not.toBeNull();
    expect(screen.queryByRole('region', { name: 'Run totals' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Release readiness and recent runs' })).toBeNull();
  });

  it('renders active phases and canonical detail links', async () => {
    const activeRun = makeRun({ id: 'run-active', projectId: 'project', phase: 'running' });
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue([activeRun]) }));
    await waitFor(() => expect(screen.getByTestId('stat-running')).toHaveTextContent('1'));
    const link = screen.getByRole('link', { name: 'main, run run-acti' });
    expect(link).toHaveAttribute('href', '/dashboard/runs/run-active');
  });

  it('leads each row with its status and branch, and keeps the run id as a quiet second line', async () => {
    const run = makeRun({
      id: 'run-12345678x',
      branch: 'feat/pay',
      commit: 'c0ffee12',
      phase: 'complete',
      outcome: 'failed',
    });
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue([run]) }));
    const row = await screen.findByTestId('run-row-run-12345678x');
    const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers.slice(0, 2)).toEqual(['Status', 'Run']);
    const link = within(row).getByRole('link', { name: 'feat/pay, run run-1234' });
    expect(link).toHaveTextContent('feat/pay');
    expect(link).not.toHaveClass('font-mono');
    expect(within(row).getByTestId('run-ref-run-12345678x')).toHaveTextContent(
      'run-1234 · c0ffee1',
    );
    // On a phone the Tests column hides and its count rides on the run's second line.
    expect(screen.getByRole('columnheader', { name: 'Tests' })).toHaveClass(
      'hidden',
      'sm:table-cell',
    );
    expect(within(row).getByTestId('run-tests-inline-run-12345678x')).toHaveClass('sm:hidden');
    // The panel is the "Every run" section's only list, so it carries no second title.
    expect(screen.queryByText('All runs')).toBeNull();
  });

  it("says Home's release verdict, so a green newest run cannot read Green beside a No-go", async () => {
    // The demo: on main, pass then fail then pass on one commit. The newest run passed, but
    // the window's pass rate is under the floor, so Home says No-go; Runs must say it too.
    const noGo = makeReadiness({
      verdict: 'no-go',
      reasons: [
        {
          code: 'pass-rate',
          level: 'no-go',
          message: 'Pass rate 66.7% is below the 80% floor',
          evidence: "pass rate over the window's runs with a verdict",
        },
      ],
    });
    const getReadiness = vi.fn(async () => noGo);
    renderRunsPage(
      makeApi({ getRuns: vi.fn().mockResolvedValue([passedRun]) }),
      makeQa({ getReadiness }),
    );
    const hero = await screen.findByRole('region', { name: 'No-go' });
    expect(hero).toHaveTextContent('Pass rate 66.7% is below the 80% floor');
    expect(screen.queryByRole('region', { name: 'Green' })).toBeNull();
    // The same reading Home takes: the first registered project, over seven days.
    expect(getReadiness).toHaveBeenCalledWith(TEST_PROJECT.id, 7);
  });

  it("dates each run by the report's own start, not by when the reports were uploaded", async () => {
    // Uploaded together a moment ago, started an hour apart: every row read "just now".
    const sent = '2026-12-12T06:31:50.600Z';
    const runs = [
      makeRun({ id: 'run-later', createdAt: sent, startedAt: '2026-12-12T05:31:50.265Z' }),
      makeRun({ id: 'run-earlier', createdAt: sent, startedAt: '2026-12-12T04:31:50.265Z' }),
      makeRun({ id: 'run-queued', createdAt: sent, startedAt: null, phase: 'queued' }),
    ];
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue(runs) }));
    const row = await screen.findByTestId('run-row-run-earlier');
    expect(screen.getByRole('columnheader', { name: 'Started' })).toBeInTheDocument();
    expect(row.querySelector('time')).toHaveAttribute('datetime', '2026-12-12T04:31:50.265Z');
    expect(screen.getByTestId('run-row-run-queued')).toHaveTextContent('Not started');
  });

  it("names a run's project as the registry does, never by its raw id", async () => {
    const uuid = '4c3440e7-5128-4441-bddc-bf617053cee0';
    const shop = { ...TEST_PROJECT, id: uuid, name: 'Demo Shop', slug: 'lupin-demo' };
    const runs = [
      makeRun({ id: 'run-shop', projectId: uuid, outcome: 'passed' }),
      makeRun({ id: 'run-gone', projectId: 'f00dfeed-0000-4000-8000-000000000000' }),
    ];
    renderRunsPage(
      makeApi({ getRuns: vi.fn().mockResolvedValue(runs) }),
      makeQa({ listProjects: vi.fn(async () => [shop]) }),
    );
    const row = await screen.findByTestId('run-row-run-shop');
    await waitFor(() => expect(row).toHaveTextContent('Demo Shop'));
    expect(row).not.toHaveTextContent(uuid);
    // A project the registry no longer holds is said so, not printed as its id.
    const gone = screen.getByTestId('run-row-run-gone');
    expect(gone).toHaveTextContent('Unknown project');
    expect(gone).not.toHaveTextContent('f00dfeed');
  });

  it('drops the project and duration columns when no run reports them', async () => {
    const unknownRun = makeRun({
      id: 'run-unknown',
      projectId: null,
      phase: 'queued',
      summary: { ...passedRun.summary, total: 0, passed: 0, durationMs: null },
    });
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue([unknownRun]) }));
    await waitFor(() => expect(screen.getByTestId('run-row-run-unknown')).toBeInTheDocument());
    const row = screen.getByTestId('run-row-run-unknown');
    expect(row).not.toHaveTextContent('UNKNOWN');
    expect(row).toHaveTextContent('No tests reported');
    expect(screen.queryByRole('columnheader', { name: 'Project' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Duration' })).toBeNull();
  });

  it('keeps a column some runs report, and dashes the runs that do not', async () => {
    const unknownRun = makeRun({
      id: 'run-unknown',
      projectId: null,
      phase: 'complete',
      outcome: 'passed',
      summary: { ...passedRun.summary, durationMs: null },
    });
    renderRunsPage(makeApi({ getRuns: vi.fn().mockResolvedValue([passedRun, unknownRun]) }));
    await waitFor(() => expect(screen.getByTestId('run-row-run-unknown')).toBeInTheDocument());
    expect(screen.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Duration' })).toBeInTheDocument();
    const row = screen.getByTestId('run-row-run-unknown');
    expect(row).not.toHaveTextContent('UNKNOWN');
    expect(row).toHaveTextContent('—');
  });
});
