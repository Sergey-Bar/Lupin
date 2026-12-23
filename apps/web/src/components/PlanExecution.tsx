import React from 'react';
import { Skeleton } from '@lupin/ui';
import type { ManualResultView, ManualRunView, PlanDetail } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { PageShell } from './PageShell.js';

/**
 * Execute a manual plan (QA OS W4): start a run, then record pass, fail, blocked or skip per
 * case. The server decides who may write; this screen only offers what the API serves.
 *
 * A result can be recorded again: the API upserts on `(run, case)`, so a mistaken click is
 * corrected rather than duplicated. The row's recorded status is shown from what the server
 * returned, not optimistically from the click.
 */
export interface PlanExecutionSource {
  load(planId: string): Promise<PlanDetail | null>;
  start(planId: string): Promise<ManualRunView>;
  record(
    runId: string,
    caseId: string,
    status: 'passed' | 'failed' | 'blocked' | 'skipped',
  ): Promise<ManualResultView>;
}

const OUTCOMES = ['passed', 'failed', 'blocked', 'skipped'] as const;

export function PlanExecution({
  planId,
  source,
}: {
  planId: string;
  source: PlanExecutionSource;
}): React.ReactElement {
  const detail = useResource(() => source.load(planId), [source, planId]);
  const [run, setRun] = React.useState<ManualRunView | null>(null);
  const [results, setResults] = React.useState<Record<string, string>>({});
  const [failure, setFailure] = React.useState<string | null>(null);

  if (detail.status === 'loading') {
    return (
      <PageShell title="Plan" testId="plan-execution-page">
        <Skeleton data-testid="plan-execution-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (detail.status === 'error') {
    return (
      <PageShell title="Plan" testId="plan-execution-page">
        <p data-testid="plan-execution-unread" role="status" className="text-sm text-fg-muted">
          Lupin could not read this plan ({detail.message}).
        </p>
      </PageShell>
    );
  }
  const value = detail.value;
  if (value === null) {
    return (
      <PageShell title="Plan" testId="plan-execution-page">
        <p data-testid="plan-execution-empty" role="status" className="text-sm text-fg-muted">
          No such plan in this workspace.
        </p>
      </PageShell>
    );
  }

  const start = async (): Promise<void> => {
    setFailure(null);
    try {
      setRun(await source.start(value.plan.id));
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
  };

  const record = async (caseId: string, status: (typeof OUTCOMES)[number]): Promise<void> => {
    if (run === null) return;
    setFailure(null);
    try {
      const result = await source.record(run.id, caseId, status);
      setResults((current) => ({ ...current, [caseId]: result.status }));
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <PageShell title={value.plan.name} testId="plan-execution-page">
      <p className="text-sm text-fg-muted">
        {value.plan.status}
        {value.plan.release === null ? '' : ` | ${value.plan.release}`} | {value.cases.length}{' '}
        case(s)
      </p>
      {failure === null ? null : (
        <p role="alert" className="text-sm text-danger">
          {failure}
        </p>
      )}

      {run === null ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-fg-muted">Start a run to record case outcomes.</p>
          <button
            type="button"
            data-testid="plan-start-run"
            onClick={() => void start()}
            className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
          >
            Start a run
          </button>
        </div>
      ) : (
        <p data-testid="plan-run-status" className="text-sm">
          Run {run.id.slice(0, 8)} | {run.status}
        </p>
      )}

      {value.cases.length === 0 ? (
        <p className="text-sm text-fg-muted">This plan has no case yet.</p>
      ) : (
        <ul data-testid="plan-cases" className="flex flex-col gap-2">
          {value.cases.map((testCase) => (
            <li
              key={testCase.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3 text-sm"
            >
              <span className="font-medium">{testCase.title}</span>
              {run === null ? (
                <span className="text-fg-muted">not run</span>
              ) : (
                <span className="flex flex-wrap items-center gap-1">
                  <span
                    data-testid={`plan-case-status-${testCase.id}`}
                    className="me-2 text-fg-muted"
                  >
                    {results[testCase.id] ?? 'not run'}
                  </span>
                  {OUTCOMES.map((outcome) => (
                    <button
                      key={outcome}
                      type="button"
                      data-testid={`plan-result-${testCase.id}-${outcome}`}
                      onClick={() => void record(testCase.id, outcome)}
                      className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
                    >
                      {outcome}
                    </button>
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
