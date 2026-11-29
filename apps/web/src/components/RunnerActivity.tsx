import React from 'react';
import { Link } from '@tanstack/react-router';
import { Badge, RotateCcw, cn } from '@lupin/ui';
import { isRunActive } from '../hooks/useRuns.js';
import type { Run } from '../lib/api.js';
import type { RepoTool } from '../lib/qa.js';
import { runDetailPath } from '../route-manifest.js';
import { Panel, Quiet, useFitCount } from './kit.js';

/** The tool a finished run executed, read from the id the server stored on the job. */
export function toolForRun(run: Run, tools: readonly RepoTool[]): RepoTool | undefined {
  const id = (run.configuration as { commandId?: unknown } | undefined)?.commandId;
  return typeof id === 'string' ? tools.find((tool) => tool.id === id && tool.runnable) : undefined;
}

const LINK =
  'rounded-sm no-underline hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus';

function outcomeTone(run: Run): 'success' | 'danger' | 'secondary' | 'default' {
  if (run.outcome === 'passed') return 'success';
  if (run.outcome === 'failed') return 'danger';
  if (isRunActive(run)) return 'default';
  return 'secondary';
}

/**
 * The latest runs, live, with one press to run any of them again.
 *
 * "Run again" re-opens the same confirmation as the list, for the tool the server recorded
 * on the job — never a replay of an argv from the browser.
 */
export function Activity({
  runs,
  tools,
  onRun,
  loading,
  error,
}: {
  runs: Run[];
  tools: readonly RepoTool[];
  onRun: (tool: RepoTool) => void;
  loading: boolean;
  error: Error | null;
}): React.ReactElement {
  const [shown, listRef] = useFitCount(52, 7);
  return (
    <Panel
      title="Activity"
      data-testid="runner-activity"
      className="flex-1"
      action={
        <Link
          to="/dashboard/runs"
          className={cn(
            LINK,
            '-my-3 inline-flex min-h-11 items-center px-1 text-xs text-fg underline decoration-border-strong underline-offset-4 hover:decoration-fg',
          )}
        >
          All runs
        </Link>
      }
    >
      <div ref={listRef} className="min-h-0 flex-1 overflow-hidden">
        {loading ? (
          <Quiet>Reading runs…</Quiet>
        ) : error ? (
          <Quiet role="alert">Could not read runs: {error.message}</Quiet>
        ) : runs.length === 0 ? (
          <Quiet>No runs yet. Start one from the list.</Quiet>
        ) : (
          <ul className="space-y-1">
            {runs.slice(0, shown).map((run) => {
              const again = toolForRun(run, tools);
              return (
                <li
                  key={run.id}
                  data-testid={`activity-${run.id}`}
                  className="flex items-center gap-1"
                >
                  <a
                    href={runDetailPath(run.id)}
                    className="flex min-h-11 min-w-0 flex-1 items-center truncate rounded-sm text-sm no-underline hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
                  >
                    {run.suite ?? run.id.slice(0, 8)}
                  </a>
                  <Badge role="status" aria-live="polite" variant={outcomeTone(run)}>
                    {(run.outcome ?? run.phase).replace('_', ' ')}
                  </Badge>
                  {again === undefined ? null : (
                    <button
                      type="button"
                      data-testid={`again-${run.id}`}
                      aria-label={`Run ${again.label} again`}
                      title="Run again"
                      onClick={() => onRun(again)}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Panel>
  );
}
