import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Route, RunDetailPage } from './run-detail.js';
import {
  cockpitFixture,
  cockpitMetric,
  makeApi,
  makePhaseEvent,
  makeQa,
  makeRun,
  TEST_PROJECT,
  TEST_TIMESTAMP,
} from '../../test-utils.js';
import { ApiError, type ApiClient, type Run, type RunEvent } from '../../lib/api.js';

const artifact = {
  id: 'artifact-1',
  runId: 'run-123',
  jobId: 'job-1',
  testId: null,
  kind: 'trace',
  name: 'trace.zip',
  contentType: 'application/zip',
  storageKey: 'runs/run-123/trace.zip',
  checksum: 'a'.repeat(64),
  sizeBytes: 1_024,
  createdAt: TEST_TIMESTAMP,
  expiresAt: null,
  legalHold: false,
  metadata: {},
};

const gate = {
  id: 'gate-1',
  runId: 'run-123',
  releaseId: 'release-1',
  policyId: 'policy-1',
  policyVersion: '1',
  policyHash: 'b'.repeat(64),
  status: 'failed' as const,
  decision: 'blocked' as const,
  reasons: ['browser:FAILED', 'product_failure:FAILED_TEST_COUNT'],
  evidenceRefs: ['run-123'],
  domainStatuses: {
    browser: 'failed' as const,
    api: 'not_configured' as const,
    mobile: 'not_configured' as const,
    performance: 'not_configured' as const,
    security: 'not_configured' as const,
    accessibility: 'not_configured' as const,
    other: 'not_configured' as const,
  },
  evaluatedAt: TEST_TIMESTAMP,
};

const passedRun = makeRun({
  id: 'run-123',
  projectId: 'lupin',
  phase: 'complete',
  outcome: 'failed',
  startedAt: TEST_TIMESTAMP,
  completedAt: TEST_TIMESTAMP,
  finishedAt: TEST_TIMESTAMP,
  tests: [
    {
      id: 'test-result-1',
      testId: 'test-1',
      title: 'loads the command center',
      suite: 'smoke',
      file: 'e2e/smoke.spec.ts',
      status: 'failed',
      startedAt: TEST_TIMESTAMP,
      finishedAt: TEST_TIMESTAMP,
      durationMs: 250,
      error: { code: 'ASSERTION_FAILED', message: 'Expected command center' },
      attempts: [
        {
          attempt: 1,
          status: 'failed',
          startedAt: TEST_TIMESTAMP,
          finishedAt: TEST_TIMESTAMP,
          durationMs: 250,
          error: { code: 'ASSERTION_FAILED', message: 'Expected command center' },
          artifactIds: [],
          metadata: {},
        },
        {
          attempt: 2,
          status: 'passed',
          startedAt: TEST_TIMESTAMP,
          finishedAt: TEST_TIMESTAMP,
          durationMs: 200,
          error: null,
          artifactIds: [],
          metadata: {},
        },
      ],
      artifactIds: [],
      metadata: {},
    },
  ],
  summary: {
    total: 1,
    passed: 0,
    failed: 1,
    flaky: 0,
    skipped: 0,
    blocked: 0,
    unknown: 0,
    durationMs: 500,
  },
  artifacts: [artifact],
  policyEvaluation: gate,
});

function detailApi(run: Run | null, overrides: Partial<ApiClient> = {}): ApiClient {
  return makeApi({
    getRun: vi.fn().mockResolvedValue(run),
    getRunArtifacts: vi.fn().mockResolvedValue(run?.artifacts ?? []),
    getRunGate: vi.fn().mockResolvedValue(run?.policyEvaluation ?? null),
    ...overrides,
  });
}

describe('RunDetailPage', () => {
  // Only `?from=cockpit` makes this page ask the cockpit anything, so the address is the rule.
  it('reads a cockpit referral from the address, and nothing else', () => {
    const validate = Route.options.validateSearch as (search: Record<string, unknown>) => unknown;
    expect(validate({ from: 'cockpit', window: 'release' })).toEqual({
      from: 'cockpit',
      window: 'release',
    });
    expect(validate({ from: 'cockpit', window: 'forever' })).toEqual({
      from: 'cockpit',
      window: '7d',
    });
    expect(validate({ from: 'runs', window: 'release' })).toEqual({});
  });
  it('leads a failed run with what failed: the tests, their errors and the gate', async () => {
    render(<RunDetailPage id="run-123" api={detailApi(passedRun)} />);
    const failed = await screen.findByTestId('run-what-failed');
    expect(failed).toHaveTextContent('1 of 1 tests failed');
    // One step from a failure to quarantining it (plan Wave 1 task 1).
    expect(within(failed).getByRole('link', { name: 'Quarantine this test' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/dashboard\/quarantine\?title=.+&file=e2e%2Fsmoke\.spec\.ts$/u),
    );
    expect(failed).toHaveTextContent('loads the command center');
    expect(failed).toHaveTextContent('Expected command center');
    expect(failed).toHaveTextContent('e2e/smoke.spec.ts');
    expect(failed).toHaveTextContent('Browser tests failed · Tests failed');
    // Above the execution summary, so the reason is the first thing on a phone.
    const summary = screen.getByRole('region', { name: 'Execution summary' });
    expect(failed.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('reads gate codes as sentences, keeps the raw code on hover, and dashes a missing duration', async () => {
    const coded = {
      ...gate,
      reasons: [
        'browser:FAILED',
        'threshold:PASS_RATE; observed=33.33; required=100; rule=browserPassRateThreshold',
      ],
    };
    const run = makeRun({
      ...passedRun,
      summary: { ...passedRun.summary, durationMs: null },
      policyEvaluation: coded,
    });
    render(
      <RunDetailPage
        id="run-123"
        api={detailApi(run, { getRunGate: vi.fn().mockResolvedValue(coded) })}
      />,
    );
    const failed = await screen.findByTestId('run-what-failed');
    expect(failed).toHaveTextContent('Browser tests failed · Pass rate 33.33%, needs 100%');
    expect(failed).not.toHaveTextContent('threshold:PASS_RATE');
    expect(screen.getAllByTitle(/threshold:PASS_RATE; observed=33.33/u).length).toBeGreaterThan(0);
    expect(screen.getByTestId('run-duration')).toHaveTextContent('—');
    expect(screen.getByTestId('run-duration')).toHaveAttribute('title', 'Not reported');
  });

  it('says a passing run passed, and draws no failure header', async () => {
    const green = makeRun({
      ...passedRun,
      outcome: 'passed',
      tests: [],
      summary: { ...passedRun.summary, total: 3, passed: 3, failed: 0 },
      policyEvaluation: null,
    });
    render(
      <RunDetailPage
        id="run-123"
        api={detailApi(green, { getRunGate: vi.fn().mockResolvedValue(null) })}
      />,
    );
    expect(await screen.findByTestId('run-verdict')).toHaveTextContent('All 3 tests passed');
    expect(screen.queryByTestId('run-what-failed')).toBeNull();
  });

  /** A run whose own result is green but which the gate does not clear. */
  function greenRun(
    gateStatus: 'passed' | 'unknown' | null,
    summary: Partial<Run['summary']> = {},
    reasons: string[] = [],
  ) {
    const gateValue =
      gateStatus === null
        ? null
        : { ...gate, status: gateStatus, decision: 'not_ready' as const, reasons };
    const run = makeRun({
      ...passedRun,
      outcome: 'passed',
      tests: [],
      summary: { ...passedRun.summary, total: 3, passed: 3, failed: 0, ...summary },
      policyEvaluation: null,
    });
    render(
      <RunDetailPage
        id="run-123"
        api={detailApi(run, { getRunGate: vi.fn().mockResolvedValue(gateValue) })}
      />,
    );
  }

  it('does not call a run green when the gate has no verdict', async () => {
    greenRun('unknown', {}, ['evidence:MISSING_REQUIRED_EVIDENCE']);
    const verdict = await screen.findByTestId('run-verdict');
    expect(verdict).not.toHaveTextContent('All 3 tests passed');
    expect(verdict).not.toHaveClass('text-success');
    expect(verdict).toHaveTextContent('3 of 3 tests passed');
    expect(verdict).toHaveTextContent('Required evidence is missing');
  });

  it('does not say "all" passed when some were skipped', async () => {
    greenRun('passed', { total: 5, passed: 3, skipped: 2 });
    const verdict = await screen.findByTestId('run-verdict');
    expect(verdict).toHaveTextContent('3 of 5 tests passed');
    expect(verdict).not.toHaveTextContent('All');
  });

  it.each([
    [
      'no tests ran',
      { outcome: 'passed' as const, summary: { total: 0, passed: 0, failed: 0 } },
      ['evidence:NO_TESTS'],
      'No tests ran',
    ],
    [
      'it timed out',
      { outcome: 'timed_out' as const, summary: { total: 4, passed: 4, failed: 0 } },
      ['timed_out:EXECUTION_TIMEOUT'],
      'The run timed out',
    ],
    [
      'the pass rate missed',
      { outcome: 'passed' as const, summary: { total: 4, passed: 4, failed: 0 } },
      ['threshold:PASS_RATE; observed=75.00; required=100; rule=browserPassRateThreshold'],
      'Pass rate 75.00%, needs 100%',
    ],
  ])(
    'heads a failure where %s with that cause, not "0 of N tests failed"',
    async (_, run, reasons, headline) => {
      const failedGate = { ...gate, reasons };
      const value = makeRun({
        ...passedRun,
        ...run,
        phase: 'complete',
        tests: [],
        summary: { ...passedRun.summary, ...run.summary },
        policyEvaluation: failedGate,
      });
      render(
        <RunDetailPage
          id="run-123"
          api={detailApi(value, { getRunGate: vi.fn().mockResolvedValue(failedGate) })}
        />,
      );
      const failed = await screen.findByTestId('run-what-failed');
      expect(within(failed).getByRole('heading', { level: 2 })).toHaveTextContent(headline);
      expect(failed).not.toHaveTextContent(/\d+ of \d+ tests failed/u);
    },
  );

  it('names the run by its short id and branch, and keeps the full id as secondary text', async () => {
    render(
      <RunDetailPage
        id="069c2b03-7a1a-4310-a407-f24b37123002"
        api={detailApi(
          makeRun({
            id: '069c2b03-7a1a-4310-a407-f24b37123002',
            branch: 'feat/express-checkout',
            commit: '7d02b5f',
          }),
        )}
      />,
    );
    // Awaited by name: the loading state has its own level-one heading.
    const heading = await screen.findByRole('heading', { level: 1, name: 'Run 069c2b03' });
    expect(heading).toBeInTheDocument();
    expect(screen.getByTestId('run-id')).toHaveTextContent('069c2b03-7a1a-4310-a407-f24b37123002');
    expect(screen.getByTestId('run-ref')).toHaveTextContent('feat/express-checkout · 7d02b5f');
  });

  it('shrinks an empty evidence panel to its sentence, and lets a full one fill its column', async () => {
    render(
      <RunDetailPage
        id="empty-evidence"
        api={detailApi(makeRun({ id: 'empty-evidence', tests: [], artifacts: [] }))}
      />,
    );
    await screen.findByTestId('run-detail-page');
    for (const name of ['Test attempts', 'Artifacts', 'Live event timeline']) {
      const panel = screen.getByRole('region', { name });
      expect(panel, name).toHaveClass('flex-none');
      expect(panel, name).not.toHaveClass('flex-1');
    }
  });

  it('keeps a panel with evidence filling its column', async () => {
    render(<RunDetailPage id="run-123" api={detailApi(passedRun)} />);
    await screen.findByTestId('run-detail-page');
    expect(screen.getByRole('region', { name: 'Test attempts' })).toHaveClass('flex-1');
  });

  it('renders loading state initially', () => {
    const api = detailApi(passedRun, { getRun: vi.fn(() => new Promise<Run>(() => undefined)) });
    render(<RunDetailPage id="run-123" api={api} />);
    expect(screen.getByTestId('run-detail-loading')).toHaveTextContent('run-123');
  });

  it('renders not found and generic error states', async () => {
    // The 404 case used to be built as `new Error('Run not found (404)')` — a plain
    // Error whose *message* carried the words the component was matching on. That
    // fixture is the defect: it made the string match look correct, and it would have
    // kept passing against a component that read the status correctly. The real
    // client throws `ApiError`, which carries the status, so that is what is thrown
    // here (ledger W-6).
    const missing = detailApi(passedRun, {
      getRun: vi.fn().mockRejectedValue(new ApiError('Run not found', 404)),
    });
    const missingView = render(<RunDetailPage id="missing" api={missing} />);
    await waitFor(() => expect(screen.getByTestId('run-not-found')).toBeInTheDocument());
    missingView.unmount();

    // A 404 with different prose still resolves as "not found", which is the whole
    // point of reading the status rather than the English.
    const reworded = detailApi(passedRun, {
      getRun: vi
        .fn()
        .mockRejectedValue(new ApiError('Aucun run ne correspond a cet identifiant', 404)),
    });
    const rewordedView = render(<RunDetailPage id="reworded" api={reworded} />);
    await waitFor(() => expect(screen.getByTestId('run-not-found')).toBeInTheDocument());
    rewordedView.unmount();

    // And the counterweight: an error whose *message* says "not found" but whose
    // status is 500 is a real failure, and is shown as one. Before this change the
    // message won and this was reported as a missing run.
    const mislabelled = detailApi(passedRun, {
      getRun: vi.fn().mockRejectedValue(new ApiError('Upstream said: run not found', 500)),
    });
    const mislabelledView = render(<RunDetailPage id="mislabelled" api={mislabelled} />);
    await waitFor(() =>
      expect(screen.getByTestId('run-error')).toHaveTextContent('Upstream said: run not found'),
    );
    mislabelledView.unmount();

    const failed = detailApi(passedRun, {
      getRun: vi.fn().mockRejectedValue(new ApiError('Database unavailable', 503)),
    });
    render(<RunDetailPage id="run-123" api={failed} />);
    await waitFor(() =>
      expect(screen.getByTestId('run-error')).toHaveTextContent('Database unavailable'),
    );
  });

  it('renders the dedicated loading state while the run is in flight', async () => {
    // Pinning the ordering between the loading and error branches. The row W-6 summary
    // also claimed the component renders `null` for an empty run; that branch is
    // currently **unreachable**, because `useRunDetail` dereferences the run before the
    // component sees it (`hooks/useDashboard.ts:131`), so a null run surfaces as an
    // error instead. Making it reachable means optional-chaining the hook, which is
    // recorded on the ledger row rather than done here.
    const stillLoading = detailApi(null, {
      getRun: vi.fn().mockImplementation(
        () =>
          new Promise(() => {
            /* never settles, which is what "still loading" looks like */
          }),
      ),
    });
    const loadingView = render(<RunDetailPage id="pending" api={stillLoading} />);
    await waitFor(() => expect(screen.getByTestId('run-detail-loading')).toBeInTheDocument());
    expect(screen.queryByTestId('run-error')).toBeNull();
    loadingView.unmount();
  });

  it('renders phase, outcome, attempts, artifacts, gate, and readiness evidence', async () => {
    const readiness = {
      releaseId: 'release-1',
      decision: 'blocked' as const,
      browser: 'failed' as const,
      domains: gate.domainStatuses,
      latestRunId: 'run-123',
      gate,
      evaluatedAt: TEST_TIMESTAMP,
    };
    const api = detailApi(passedRun, { getReleaseReadiness: vi.fn().mockResolvedValue(readiness) });
    render(
      <RunDetailPage
        id="run-123"
        api={api}
        qa={makeQa({ listProjects: async () => [TEST_PROJECT] })}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('run-detail-page')).toBeInTheDocument());
    expect(screen.getByTestId('run-phase')).toHaveTextContent('complete');
    expect(screen.getByTestId('run-status')).toHaveTextContent('Failed');
    // The project by its registry name, never the id the CI job set.
    await waitFor(() => expect(screen.getByTestId('run-project')).toHaveTextContent('Lupin'));
    expect(screen.getByTestId('run-project')).not.toHaveTextContent('lupin');
    expect(screen.getByTestId('run-total')).toHaveTextContent('1');
    expect(screen.getByTestId('test-test-result-1')).toHaveTextContent('loads the command center');
    expect(screen.getByTestId('test-error-test-result-1')).toHaveTextContent(
      'Expected command center',
    );
    expect(screen.getByRole('link', { name: 'trace.zip' })).toHaveAttribute(
      'href',
      '/api/v1/artifacts/artifact-1',
    );
    // A size a person reads, and an ellipsis with the whole checksum on hover (ledger MNT-190).
    const meta = screen.getByTitle(`SHA-256 ${'a'.repeat(64)}`);
    expect(meta).toHaveTextContent(`SHA-256 ${'a'.repeat(12)}…`);
    expect(meta.parentElement).toHaveTextContent('trace · 1 KB ·');
    expect(screen.getByTestId('run-gate')).toHaveTextContent('Browser tests failed');
    expect(screen.getByTestId('run-readiness')).toHaveTextContent('Not configured');
  });

  it('says what is unknown about a run, and leaves out context nobody reported', async () => {
    const unknownRun = makeRun({
      id: 'unknown',
      projectId: null,
      environmentId: null,
      releaseId: null,
      phase: 'queued',
    });
    render(<RunDetailPage id="unknown" api={detailApi(unknownRun)} />);
    await waitFor(() => expect(screen.getByTestId('run-detail-page')).toBeInTheDocument());
    // A reporter-sent run has no project, environment or release: those cells are omitted
    // rather than drawn as a row of UNKNOWN.
    expect(screen.queryByTestId('run-project')).toBeNull();
    const context = screen.getByRole('region', { name: 'Run context' });
    expect(context).not.toHaveTextContent('Environment');
    expect(context).not.toHaveTextContent('Release');
    expect(context).toHaveTextContent('Branch / Commit');
    expect(screen.getByTestId('run-duration')).toHaveTextContent('—');
    expect(screen.getByTestId('run-gate')).toHaveTextContent('Unknown');
    expect(screen.getByText(/No events have been observed/iu)).toBeInTheDocument();
  });

  it('wraps a context value rather than cutting it off, so a time is never "18:30:53 …"', async () => {
    render(<RunDetailPage id="unknown" api={detailApi(makeRun({ id: 'unknown' }))} />);
    await waitFor(() => expect(screen.getByTestId('run-detail-page')).toBeInTheDocument());
    const context = screen.getByRole('region', { name: 'Run context' });
    for (const value of context.querySelectorAll('dd')) {
      expect(value.className).not.toMatch(/\btruncate\b/);
    }
  });

  it('draws the phase timeline as a quiet step line, not a row of outlined chips', async () => {
    render(
      <RunDetailPage id="unknown" api={detailApi(makeRun({ id: 'unknown', phase: 'running' }))} />,
    );
    await waitFor(() => expect(screen.getByTestId('run-detail-page')).toBeInTheDocument());
    const timeline = screen.getByRole('list', { name: 'Run phase timeline' });
    for (const step of timeline.querySelectorAll('li')) {
      expect(step.className).not.toMatch(/\b(border|rounded-full)\b/);
    }
    expect(screen.getByTestId('phase-running')).toHaveAttribute('aria-current', 'step');
  });

  /**
   * An artifact with no `name` is labelled by its kind.
   *
   * `{artifact.name ?? artifact.kind}` is the difference between a link that says
   * "screenshot" and one that says nothing at all, because the API omits `name` for
   * an artifact produced by a reporter that never named it. Rendering an empty link
   * would be the alternative, and an empty link in an evidence panel is unreadable:
   * a reader cannot tell which of four screenshots they are about to open.
   */
  it('labels an artifact by its kind when the API gives it no name', async () => {
    const unnamed = { ...artifact, name: null as unknown as string };
    const unnamedRun = makeRun({ id: 'unnamed', artifacts: [unnamed] });
    render(
      <RunDetailPage
        id="unnamed"
        api={detailApi(unnamedRun, { getRunArtifacts: vi.fn().mockResolvedValue([unnamed]) })}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('run-detail-page')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'trace' })).toHaveAttribute(
      'href',
      '/api/v1/artifacts/artifact-1',
    );
  });

  // Forty artifacts were one scrolling list, against the page's no-scroll rule (ledger MNT-191).
  it('pages a long artifact list, and says which page it is on', async () => {
    const many = Array.from({ length: 40 }, (_, index) => ({
      ...artifact,
      id: `artifact-${String(index)}`,
      name: `file-${String(index)}.zip`,
    }));
    render(
      <RunDetailPage id="run-123" api={detailApi(makeRun({ ...passedRun, artifacts: many }))} />,
    );
    expect(await screen.findByRole('link', { name: 'file-0.zip' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'file-39.zip' })).toBeNull();
    const pages = screen.getByRole('navigation', { name: 'artifacts pages' });
    expect(pages).toHaveTextContent(/^1–\d+ of 40/u);
    fireEvent.click(screen.getByRole('button', { name: 'Next artifacts page' }));
    expect(screen.queryByRole('link', { name: 'file-0.zip' })).toBeNull();
  });

  /**
   * A finished run says Reconnecting, and nothing on the page says Live.
   *
   * The badge distinguishes "the event stream is attached" from "the page has
   * loaded a run and is no longer watching it", which is the difference between
   * evidence you can expect to update and evidence you are looking at frozen. The
   * `LIVE` half was asserted and the other half was not, so a page that rendered
   * `LIVE` unconditionally would have passed every test here.
   */
  it('marks a completed run as not live rather than as live', async () => {
    render(<RunDetailPage id="run-123" api={detailApi(passedRun)} />);
    await waitFor(() => expect(screen.getByTestId('run-detail-page')).toBeInTheDocument());
    expect(screen.queryByText('Live')).toBeNull();
    expect(screen.getByText('Reconnecting')).toBeInTheDocument();
  });

  it('records live canonical events in the timeline', async () => {
    let emit: ((event: ReturnType<typeof makePhaseEvent>) => void) | undefined;
    const api = detailApi(passedRun, {
      subscribeToRunEvents: vi.fn((subscription) => {
        emit = subscription.onEvent;
        return () => undefined;
      }),
    });
    render(<RunDetailPage id="run-123" api={api} />);
    await waitFor(() => expect(screen.getByTestId('run-detail-page')).toBeInTheDocument());
    act(() => {
      emit?.(
        makePhaseEvent({ runId: 'run-123', sequence: 4, phase: 'complete', outcome: 'passed' }),
      );
    });
    await waitFor(() => expect(screen.getByText('run.phase_changed')).toBeInTheDocument());
  });

  it('appends a running job output to the live log, not the event timeline', async () => {
    let emit: ((event: RunEvent) => void) | undefined;
    const api = detailApi(passedRun, {
      subscribeToRunEvents: vi.fn((subscription) => {
        emit = subscription.onEvent;
        return () => undefined;
      }),
    });
    render(<RunDetailPage id="run-123" api={api} />);
    await waitFor(() => expect(screen.getByTestId('run-detail-page')).toBeInTheDocument());
    const log: RunEvent = {
      version: '1',
      eventId: 'log-1',
      sequence: 7,
      occurredAt: TEST_TIMESTAMP,
      runId: 'run-123',
      type: 'run.log',
      payload: { stream: 'stdout', lines: ['compiling', 'running tests'] },
    };
    act(() => emit?.(log));
    await waitFor(() => expect(screen.getByTestId('live-logs')).toHaveTextContent('compiling'));
    expect(screen.getByTestId('live-logs')).toHaveTextContent('running tests');
    // The batch is output, not a timeline entry: a job can emit hundreds of them.
    expect(screen.queryByText('run.log')).toBeNull();
  });

  it('cancels an active run and refetches authoritative state', async () => {
    const active = makeRun({ id: 'active', phase: 'running' });
    const cancelled = makeRun({ id: 'active', phase: 'cancelled', outcome: 'cancelled' });
    const api = detailApi(active, {
      getRun: vi.fn().mockResolvedValueOnce(active).mockResolvedValue(cancelled),
      cancelRun: vi.fn().mockResolvedValue(cancelled),
    });
    render(<RunDetailPage id="active" api={api} />);
    await waitFor(() => expect(screen.getByTestId('cancel-run')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('cancel-run'));
    await waitFor(() => expect(api.cancelRun).toHaveBeenCalledWith('active'));
    await waitFor(() => expect(screen.getByTestId('run-phase')).toHaveTextContent('cancelled'));
  });

  it('retries a failed run and links to the new canonical run', async () => {
    const failed = makeRun({ id: 'failed', phase: 'complete', outcome: 'failed' });
    const retried = makeRun({
      id: 'retry-run',
      phase: 'queued',
      attempt: 2,
      retryOfRunId: 'failed',
    });
    const api = detailApi(failed, { retryRun: vi.fn().mockResolvedValue(retried) });
    render(<RunDetailPage id="failed" api={api} />);
    await waitFor(() => expect(screen.getByTestId('retry-run')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('retry-run'));
    await waitFor(() =>
      expect(screen.getByTestId('retry-run-link')).toHaveAttribute(
        'href',
        '/dashboard/runs/retry-run',
      ),
    );
    expect(api.retryRun).toHaveBeenCalledWith('failed');
  });

  it('links a rerun to the run it reran (plan Wave 1 task 2)', async () => {
    const rerun = makeRun({ id: 'retry-run', attempt: 2, retryOfRunId: 'failed-run-1' });
    render(<RunDetailPage id="retry-run" api={detailApi(rerun)} />);
    expect(await screen.findByTestId('rerun-of')).toHaveAttribute(
      'href',
      '/dashboard/runs/failed-run-1',
    );
  });

  it('renders terminal infrastructure phases and tests without attempts', async () => {
    const run = makeRun({
      id: 'infra-run',
      phase: 'infra_failed',
      outcome: 'infra_failed',
      tests: [
        {
          id: 'test-no-attempt',
          testId: 'test-no-attempt',
          title: 'unattempted browser test',
          suite: null,
          file: null,
          status: 'blocked',
          startedAt: null,
          finishedAt: null,
          durationMs: null,
          error: null,
          attempts: [],
          artifactIds: [],
          metadata: {},
        },
      ],
    });
    render(<RunDetailPage id={run.id} api={detailApi(run)} />);
    await waitFor(() => expect(screen.getByTestId('run-phase')).toHaveTextContent('infra_failed'));
    expect(screen.getByTestId('run-status')).toHaveTextContent('Infra failed');
    expect(screen.getByTestId('phase-infra_failed')).toBeInTheDocument();
    expect(screen.getByTestId('test-test-no-attempt')).toHaveTextContent('Unknown');
    expect(screen.getByText('No retry attempts were reported.')).toBeInTheDocument();
  });

  it('surfaces auxiliary evidence and action failures honestly', async () => {
    const active = makeRun({ id: 'active-failure', phase: 'running' });
    const api = detailApi(active, {
      getRunArtifacts: vi.fn().mockRejectedValue(new Error('artifact store offline')),
      cancelRun: vi.fn().mockRejectedValue(new Error('cancel rejected')),
      retryRun: vi.fn().mockRejectedValue(new Error('retry rejected')),
    });
    render(<RunDetailPage id={active.id} api={api} />);
    await waitFor(() =>
      expect(screen.getByText(/artifact metadata could not be refreshed/iu)).toBeInTheDocument(),
    );
    expect(
      screen.queryByText('No persisted artifacts have been reported.'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.getRunArtifacts).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByTestId('cancel-run'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('cancel rejected'));
  });

  it('names the board or rig an embedded run needed, and nothing for one that needed none', async () => {
    const firmware = makeRun({
      ...passedRun,
      id: 'run-fw',
      requiredCapabilities: ['hil', 'board:esp32-s3'],
      labels: ['nightly'],
    });
    const { unmount } = render(<RunDetailPage id={firmware.id} api={detailApi(firmware)} />);
    expect(await screen.findByTestId('run-target')).toHaveTextContent(
      'hil · board:esp32-s3 · nightly',
    );
    unmount();
    const plain = makeRun({ ...passedRun, requiredCapabilities: [], labels: [] });
    render(<RunDetailPage id={plain.id} api={detailApi(plain)} />);
    await screen.findByTestId('run-phase');
    expect(screen.queryByTestId('run-target')).toBeNull();
  });
});

describe('RunDetailPage from the cockpit', () => {
  const driver = {
    kind: 'run' as const,
    ref: 'run-123',
    label: 'Run on abc1234',
    url: null,
    candidate: true,
    change: -10,
    at: null,
  };
  const named = () =>
    vi.fn(async () =>
      cockpitFixture({
        metrics: [cockpitMetric({ id: 'coverage', label: 'Coverage', drivers: [driver] })],
      }),
    );

  it('says the dashboard names this run, when the person came from the cockpit and it does', async () => {
    const getCockpit = named();
    render(
      <RunDetailPage
        id="run-123"
        api={detailApi(passedRun)}
        scoreContext={{ window: 'release' }}
        cockpit={getCockpit}
      />,
    );
    const banner = await screen.findByTestId('score-impact');
    expect(banner).toHaveTextContent('Possibly behind Coverage (-10 pts)');
    expect(getCockpit).toHaveBeenCalledWith(
      { window: 'release', projectId: 'lupin' },
      expect.any(AbortSignal),
    );
    expect(screen.getByTestId('run-detail-page')).toContainElement(banner);
  });

  it('asks the cockpit nothing when the person did not come from it', async () => {
    const getCockpit = named();
    render(<RunDetailPage id="run-123" api={detailApi(passedRun)} cockpit={getCockpit} />);
    await screen.findByTestId('run-what-failed');
    expect(getCockpit).not.toHaveBeenCalled();
    expect(screen.queryByTestId('score-impact')).toBeNull();
  });

  it('shows no banner for a run the cockpit does not name, and the page is unchanged', async () => {
    const getCockpit = vi.fn(async () => cockpitFixture());
    render(
      <RunDetailPage
        id="run-123"
        api={detailApi(passedRun)}
        scoreContext={{ window: '7d' }}
        cockpit={getCockpit}
      />,
    );
    await screen.findByTestId('run-what-failed');
    await waitFor(() => expect(getCockpit).toHaveBeenCalled());
    // Wait on the read, not the clock (ledger MNT-200).
    await act(async () => {
      await getCockpit.mock.results[0]?.value;
    });
    expect(screen.queryByTestId('score-impact')).toBeNull();
  });
});

describe('the live run hero', () => {
  it('leads with the verdict and retries only the failed tests in one click', async () => {
    const failed = makeRun({
      id: 'red',
      phase: 'complete',
      outcome: 'failed',
      summary: { ...makeRun().summary, total: 3, passed: 1, failed: 2 },
      tests: [
        { id: 't1', title: 'pays', status: 'failed', attempts: [], artifactIds: [], metadata: {} },
        { id: 't2', title: 'ships', status: 'failed', attempts: [], artifactIds: [], metadata: {} },
      ],
    });
    const retryRun = vi.fn().mockResolvedValue(makeRun({ id: 'again' }));
    render(<RunDetailPage id="red" api={detailApi(failed, { retryRun })} />);
    const hero = await screen.findByRole('region', { name: 'Failed' });
    expect(hero).toHaveTextContent('2 of 3 tests failed.');
    fireEvent.click(within(hero).getByRole('button', { name: 'Retry 2 failed tests' }));
    await waitFor(() =>
      expect(retryRun).toHaveBeenCalledWith('red', undefined, { scope: 'failed' }),
    );
  });

  it('counts a running run live, with no verdict yet', async () => {
    const running = makeRun({
      id: 'live',
      phase: 'running',
      outcome: null,
      summary: { ...makeRun().summary, total: 10, passed: 3, failed: 1 },
    });
    render(<RunDetailPage id="live" api={detailApi(running)} />);
    const hero = await screen.findByRole('region', { name: 'Running' });
    expect(hero).toHaveTextContent('4 of 10 tests reported · 1 failing so far');
  });
});

describe('the failures, grouped by what broke them', () => {
  const test = (id: string, status: 'passed' | 'failed', message?: string) => ({
    id,
    title: `checkout › ${id}`,
    file: 'e2e/checkout.spec.ts',
    status,
    durationMs: 1200,
    attempts: [],
    artifactIds: [],
    metadata: {},
    ...(message === undefined ? {} : { error: { code: 'ASSERTION_FAILED', message } }),
  });

  it('puts one group per error first, biggest first, and folds the passes', async () => {
    const run = makeRun({
      ...passedRun,
      outcome: 'failed',
      tests: [
        test('pass-1', 'passed'),
        test('a', 'failed', 'expected the cart to settle within 5000ms'),
        test('b', 'failed', 'expected the cart to settle within 5000ms'),
        test('c', 'failed', 'card was declined'),
        test('pass-2', 'passed'),
      ] as never,
    });
    render(<RunDetailPage id="run-123" api={detailApi(run)} />);
    const groups = await screen.findAllByTestId('failure-group');
    expect(
      groups.map((group) => within(group).getByTestId('failure-group-head').textContent),
    ).toEqual(['2 testsexpected the cart to settle within 5000ms', '1 testcard was declined']);
    const passed = screen.getByTestId('passed-tests');
    expect(passed.tagName).toBe('DETAILS');
    expect(passed).not.toHaveAttribute('open');
    expect(passed.querySelector('summary')).toHaveTextContent('2 passed');
  });
});

it('keeps failed-only retry errors visible and lets the user retry successfully', async () => {
  const failed = makeRun({
    id: 'retry-error',
    tests: [
      {
        id: 'checkout',
        title: 'Checkout',
        status: 'failed',
        attempts: [],
        artifactIds: [],
        metadata: {},
      },
    ],
    outcome: 'failed',
    summary: { ...makeRun().summary, total: 1, failed: 1, passed: 0 },
  });
  const retryRun = vi
    .fn()
    .mockRejectedValueOnce(new Error('Runner unavailable'))
    .mockResolvedValueOnce(makeRun({ id: 'verified-next' }));
  render(<RunDetailPage id={failed.id} api={detailApi(failed, { retryRun })} />);
  const hero = await screen.findByRole('region', { name: 'Failed' });
  fireEvent.click(within(hero).getByRole('button', { name: 'Retry the failed test' }));
  expect(await within(hero).findByRole('alert')).toHaveTextContent('Runner unavailable');
  fireEvent.click(within(hero).getByRole('button', { name: 'Retry the failed test' }));
  expect(await screen.findByTestId('retry-run-link')).toHaveAttribute(
    'href',
    '/dashboard/runs/verified-next',
  );
  expect(screen.getByText('A new run was created. Open it to verify the result.')).toBeVisible();
});
