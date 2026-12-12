import React from 'react';
import { createRoute } from '@tanstack/react-router';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  EmptyState,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  LiveDot,
  Status,
  Hero,
  ButtonLink,
} from '@lupin/ui';
import { areaHero } from '../../lib/hero.js';
import { Route as dashboardRoute } from '../dashboard.js';
import { LaunchRunForm, ReleaseReadinessCard } from '../dashboard.js';
import { Bdi, UserText } from '../../components/Bidi.js';
import { createQaClient } from '../../lib/qa-client.js';
import {
  PageFrame,
  PageHeader,
  PagerControls,
  usePager,
  useFitCount,
} from '../../components/kit.js';
import { isRunActive, useRuns } from '../../hooks/useRuns.js';
import { defaultApiClient, type ApiClient, type Run } from '../../lib/api.js';
import { Timestamp } from '../../components/Timestamp.js';
import { formatDuration } from '../../lib/insights.js';
import { runDetailPath } from '../../route-manifest.js';
import { AreaPage, type AreaItem } from '../../components/AreaPage.js';
import { failedTests, failureTitle, retryLabel, runsNeedingYou } from '../../lib/attention.js';

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/runs',
  component: () => <RunsListPage />,
});

/**
 * What the Runs area asks of a reader: each branch whose **newest** run is red, with one
 * click that retries just the tests that broke, then any run that has been going for over an
 * hour. A branch that went red and then green again is not asked about; it is already fixed.
 */
export function runAreaItems(
  runs: readonly Run[],
  api: Pick<ApiClient, 'retryRun'>,
  now: Date,
): AreaItem[] {
  const { red, stuck } = runsNeedingYou(runs, now);
  return [...red.map((run) => redItem(run, api)), ...stuck.map(stuckItem)];
}

function redItem(run: Run, api: Pick<ApiClient, 'retryRun'>): AreaItem {
  const failed = failedTests(run);
  return {
    id: `run-${run.id}`,
    title: failureTitle(run),
    detail: run.suite ?? (run.branch === null ? 'Latest run' : 'Latest run on this branch'),
    tone: 'bad',
    evidence: { label: 'Inspect failure', to: `/dashboard/runs/${encodeURIComponent(run.id)}` },
    at: run.completedAt ?? run.startedAt ?? run.createdAt,
    action: {
      label: retryLabel(failed),
      busyLabel: 'Retrying',
      run: async () => {
        const next = await api.retryRun(run.id, undefined, {
          scope: failed > 0 ? 'failed' : 'all',
        });
        return { to: `/dashboard/runs/${encodeURIComponent(next.id)}` };
      },
    },
  };
}

function stuckItem(run: Run): AreaItem {
  return {
    id: `run-${run.id}`,
    title: `${run.branch ?? run.suite ?? run.testType} has been running over an hour`,
    detail: 'It may be stuck',
    tone: 'warn',
    at: run.startedAt ?? run.createdAt,
    action: { label: 'Open run', to: runDetailPath(run.id) },
  };
}

/**
 * A run as a person names it: the branch (or the suite) in the body face, the link to the run,
 * and its id and commit as a quiet second line for the reader matching it against CI.
 */
function RunName({ run }: { run: Run }): React.ReactElement {
  const id = run.id.slice(0, 8);
  const name = run.branch ?? run.suite ?? `Run ${id}`;
  return (
    <div className="min-w-0">
      <a
        href={runDetailPath(run.id)}
        aria-label={`${name}, run ${id}`}
        className="inline-flex min-h-6 max-w-full items-center rounded-sm text-sm font-medium text-fg hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
      >
        <Bdi className="truncate">{name}</Bdi>
      </a>
      <p data-testid={`run-ref-${run.id}`} className="tabular-nums text-xs text-fg-muted">
        {id}
        {run.commit === null ? null : ` · ${run.commit.slice(0, 7)}`}
        <span data-testid={`run-tests-inline-${run.id}`} className="sm:hidden">
          {` · ${testsText(run)}`}
        </span>
      </p>
    </div>
  );
}

/** Passed of total, the reading the Tests column and a phone's second line share. */
function testsText(run: Run): string {
  return run.summary.total > 0
    ? `${String(run.summary.passed)}/${String(run.summary.total)}`
    : 'No tests reported';
}

export function runVerdict(count: number): string {
  // Says what it judges: the newest run per branch, which can be green while Home's release
  // verdict (the window's pass rate) is No-go. Naming the scope is what keeps them consistent.
  if (count === 0) return 'The newest run on every branch passed.';
  return count === 1 ? 'One branch needs you.' : `${String(count)} branches need you.`;
}

/**
 * Every run, paged into the viewport, with readiness and the live feed beside it.
 *
 * The launch form is a dialog rather than a block above the table: eight fields above the
 * evidence made the page a form you had to scroll past to read anything, and the redesign's
 * rule is that a screen fits. It stays mounted while closed, so its state survives a
 * close-and-reopen and the idempotency key it holds is not minted twice for one run.
 */
function readProjects(): Promise<ReadonlyArray<{ id: string; name: string }>> {
  return createQaClient().listProjects();
}

export function RunsListPage({
  api = defaultApiClient,
  navigate = (to) => window.location.assign(to),
  now = () => new Date(),
  projects = readProjects,
}: {
  api?: ApiClient;
  navigate?: (to: string) => void;
  now?: () => Date;
  /** The registered projects, so a row names its project rather than printing its id. */
  projects?: () => Promise<ReadonlyArray<{ id: string; name: string }>>;
}) {
  const { runs, isLoading, error, isLive, refresh } = useRuns(api);
  const [projectNames, setProjectNames] = React.useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  React.useEffect(() => {
    let live = true;
    projects().then(
      (list) => {
        if (live) setProjectNames(new Map(list.map((project) => [project.id, project.name])));
      },
      // A failed read keeps the id: the column is a convenience, not the run's evidence.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [projects]);
  const [launching, setLaunching] = React.useState(false);
  // The table measures its own panel: a row is ~74px (the name and its id line) under a ~44px
  // head, with ~40px kept for the pager beneath it.
  const [size, tableBox] = useFitCount(74, 8, 44 + 40);
  const pager = usePager(runs, size);
  const showProject = runs.some((run) => run.projectId != null);
  const showDuration = runs.some((run) => run.summary.durationMs != null);
  const latestReleaseId = runs.find((run) => run.releaseId)?.releaseId ?? null;

  if (isLoading) {
    return (
      <div
        data-testid="runs-list-loading"
        role="status"
        aria-label="Loading runs"
        className="space-y-3"
      >
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  if (error) {
    return (
      <PageFrame>
        <PageHeader title="Runs" />
        <EmptyState
          headingLevel={2}
          data-testid="runs-list-error"
          title="Runs unavailable"
          description="Lupin could not load your runs. Try again. If this continues, ask the installation owner to check the API service and its logs."
          action={
            <div className="space-y-3">
              <Button onClick={() => void refresh()}>Try loading runs again</Button>
              <details className="text-sm text-fg-muted">
                <summary className="cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus">
                  Technical details
                </summary>
                <p className="mt-2">{error.message}</p>
              </details>
            </div>
          }
        />
      </PageFrame>
    );
  }

  const passed = runs.filter((run) => run.outcome === 'passed').length;
  const failed = runs.filter((run) => run.outcome === 'failed').length;
  const active = runs.filter(isRunActive).length;

  const table = (
    <>
      {runs.length === 0 ? (
        <EmptyState
          headingLevel={2}
          data-testid="runs-list-empty"
          title="No execution evidence"
          description="Start a tool from the Runner, launch a browser run, or let the dashboard show what is blocking you."
          action={
            <ButtonLink href="/dashboard/runner" variant="secondary">
              Open the runner
            </ButtonLink>
          }
        />
      ) : (
        // The "Every run" section names this list; a second title on the panel said it twice.
        <div
          data-testid="runs-table"
          className="flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl surface-pane p-5 sm:p-6"
        >
          {/*
            A column no run fills is a column of dashes. Reporter-sent runs carry neither a
            project nor a duration, so both columns appear only once some run has one.
          */}
          <div ref={tableBox} className="min-h-0 flex-1 overflow-hidden">
            <Table aria-label="Runs">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-32">Status</TableHead>
                  <TableHead>Run</TableHead>
                  {showProject ? (
                    <TableHead className="hidden lg:table-cell">Project</TableHead>
                  ) : null}
                  <TableHead className="hidden md:table-cell">Created</TableHead>
                  {showDuration ? (
                    <TableHead className="hidden sm:table-cell text-end">Duration</TableHead>
                  ) : null}
                  <TableHead className="hidden sm:table-cell text-end">Tests</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pager.items.map((run) => (
                  <TableRow key={run.id} data-testid={`run-row-${run.id}`}>
                    <TableCell>
                      {/* One status pill: the phase while it runs, the outcome once it ends. A
                          polite live region on it alone, so a status flip is spoken without
                          re-reading the row. */}
                      <span
                        data-testid={`run-status-${run.id}`}
                        role="status"
                        aria-live="polite"
                        className="inline-flex"
                      >
                        {isRunActive(run) ? (
                          <Status state={run.phase} />
                        ) : (
                          <Status data-testid={`run-outcome-${run.id}`} state={run.outcome} />
                        )}
                      </span>
                    </TableCell>
                    <TableCell>
                      <RunName run={run} />
                    </TableCell>
                    {showProject ? (
                      <TableCell className="hidden lg:table-cell">
                        {run.projectId == null ? (
                          '—'
                        ) : projectNames.has(run.projectId) ? (
                          <UserText>{projectNames.get(run.projectId)}</UserText>
                        ) : (
                          <Bdi className="tabular-nums text-xs text-fg-muted">
                            {run.projectId.slice(0, 8)}
                          </Bdi>
                        )}
                      </TableCell>
                    ) : null}
                    <TableCell className="hidden md:table-cell">
                      <Timestamp value={run.createdAt} empty="Not started" />
                    </TableCell>
                    {showDuration ? (
                      <TableCell numeric className="hidden sm:table-cell">
                        {run.summary.durationMs != null
                          ? formatDuration(run.summary.durationMs)
                          : '—'}
                      </TableCell>
                    ) : null}
                    <TableCell numeric className="hidden sm:table-cell">
                      {testsText(run)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PagerControls pager={pager} label="run" />
        </div>
      )}
    </>
  );
  const readiness = <ReleaseReadinessCard releaseId={latestReleaseId} api={api} />;
  // The launch button is the page's primary only when nothing needs you; a needs-you row
  // (Retry) owns the one solid fill otherwise.
  const headerActions = (primary: boolean) => (
    <>
      <LiveDot data-testid="runs-live-state" live={isLive} />
      <Button
        data-testid="launch-run-open"
        variant={primary ? 'primary' : 'secondary'}
        onClick={() => setLaunching(true)}
        className="min-h-11"
      >
        New browser run
      </Button>
    </>
  );
  const launch = (
    <Dialog
      open={launching}
      onOpenChange={setLaunching}
      aria-label="Launch browser run"
      className="max-w-2xl"
    >
      <DialogContent>
        <DialogClose label="Close" />
        <LaunchRunForm
          api={api}
          onCreated={() => {
            void refresh();
          }}
        />
      </DialogContent>
    </Dialog>
  );
  const subtitle = 'All projects · All branches · Every run, newest first.';

  if (runs.length === 0) {
    return (
      <PageFrame data-testid="runs-list-page">
        <PageHeader title="Runs" subtitle={subtitle} actions={headerActions(true)} />
        {table}
        {readiness}
        {launch}
      </PageFrame>
    );
  }

  const items = runAreaItems(runs, api, now());
  const red = items.filter((item) => item.tone === 'bad').length;
  const warn = items.filter((item) => item.tone === 'warn').length;
  const runsHero = areaHero({ bad: red, warn }, runVerdict(red));
  return (
    <>
      <AreaPage
        title="Runs"
        subtitle={subtitle}
        verdict={runVerdict(red)}
        hero={
          <Hero
            headingLevel={2}
            verdict={runsHero.verdict}
            word={runsHero.word}
            reason={runsHero.reason}
            facts={[
              { label: 'Failed', value: String(failed), testId: 'stat-failed' },
              { label: 'Passed', value: String(passed), testId: 'stat-passed' },
              { label: 'Running', value: String(active), testId: 'stat-running' },
              { label: 'Total', value: String(runs.length), testId: 'stat-total' },
            ]}
          />
        }
        items={items}
        navigate={navigate}
        clear="Nothing to retry. The newest run on every branch passed."
        detailsOpen
        detailsTitle="Every run"
        actions={headerActions(items.length === 0)}
        details={
          // One list, the full width: the counts are in the status band above. The release's
          // own gate evidence follows the list (the release-readiness E2E reads it here); the
          // side column and its second, shorter run list are gone.
          <div className="flex flex-col gap-3">
            <div data-testid="runs-list-page" className="flex h-[66vh] min-h-96 flex-col">
              {table}
            </div>
            {readiness}
          </div>
        }
      />
      {launch}
    </>
  );
}
