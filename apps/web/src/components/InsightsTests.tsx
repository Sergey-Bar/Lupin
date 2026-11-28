import React from 'react';
import { Button, Flame, Sparkline, Timer, cn } from '@lupin/ui';
import { Panel, Quiet } from './kit.js';
import type { ApiClient } from '../lib/api.js';
import type { FlakyTest, SlowTest } from '../lib/qa.js';
import { formatDuration } from '../lib/insights.js';
import { testHistoryPath } from '../route-manifest.js';

/** A score bar: the share of a test's runs that disagreed with the one before. */
function ScoreBar({ score }: { score: number }): React.ReactElement {
  return (
    <span
      aria-hidden="true"
      className="block h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
    >
      <span
        className="block h-full rounded-full bg-chart-flaky"
        style={{ width: `${String(Math.max(4, Math.round(score * 100)))}%` }}
      />
    </span>
  );
}

export function FlakyPanel({
  tests,
  api,
  projectId,
}: {
  tests: readonly FlakyTest[];
  api: ApiClient;
  projectId: string;
}): React.ReactElement {
  const [quarantined, setQuarantined] = React.useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = React.useState<string | null>(null);
  const quarantine = async (test: FlakyTest) => {
    setFailure(null);
    try {
      await api.addQuarantine({
        testTitle: test.title,
        testFile: test.file ?? '(unknown file)',
        stableId: test.key,
        projectId,
        reason: `Flaky in Insights: ${String(test.flips)} flips, ${String(test.flaky)} retries over ${String(test.runs)} runs`,
      });
      setQuarantined((current) => new Set([...current, test.key]));
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
    }
  };
  return (
    <Panel
      title="Flaky leaderboard"
      data-testid="insights-flaky"
      className="flex-1"
      action={<Flame size={14} aria-hidden="true" className="text-chart-flaky" />}
    >
      {failure === null ? null : (
        <p role="alert" className="mb-2 shrink-0 truncate text-xs text-danger" title={failure}>
          {failure}
        </p>
      )}
      <div
        tabIndex={0}
        role="region"
        aria-label="Test list"
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {tests.length === 0 ? (
          <Quiet>No test flipped between passing and failing in this window.</Quiet>
        ) : (
          <ol className="space-y-1">
            {tests.map((test, index) => (
              <li
                key={test.key}
                data-testid={`flaky-${String(index)}`}
                className="flex items-center gap-2"
              >
                <span className="w-5 shrink-0 text-end tabular-nums text-xs text-fg-muted">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <a
                    href={testHistoryPath(test.key)}
                    className="block min-h-6 truncate py-0.5 text-sm text-fg underline decoration-border-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
                    title={test.key}
                  >
                    {test.title}
                  </a>
                  <div className="flex items-center gap-2">
                    <ScoreBar score={test.score} />
                    <span className="shrink-0 tabular-nums text-xs text-fg-muted">
                      {`${String(Math.round(test.score * 100))}% · ${String(test.flips)} flips · ${String(test.flaky)} retried`}
                    </span>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={quarantined.has(test.key)}
                  onClick={() => void quarantine(test)}
                  aria-label={
                    quarantined.has(test.key)
                      ? `${test.title} quarantine requested`
                      : `Quarantine ${test.title}`
                  }
                  className="min-h-11 shrink-0"
                >
                  {quarantined.has(test.key) ? 'Requested' : 'Quarantine'}
                </Button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Panel>
  );
}

export function SlowPanel({ tests }: { tests: readonly SlowTest[] }): React.ReactElement {
  return (
    <Panel
      title="Slowest tests"
      data-testid="insights-slow"
      className="flex-1"
      action={<Timer size={14} aria-hidden="true" className="text-chart-2" />}
    >
      <div
        tabIndex={0}
        role="region"
        aria-label="Test list"
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {tests.length === 0 ? (
          <Quiet>No test reported a duration in this window.</Quiet>
        ) : (
          <ul className="divide-y divide-border">
            {tests.map((test) => {
              const series = test.daily.filter((value): value is number => value !== null);
              return (
                <li
                  key={test.key}
                  data-testid="slow-test"
                  className="flex min-h-12 items-center gap-3 py-1"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm" title={test.key}>
                      {test.title}
                    </div>
                    <div className="tabular-nums text-xs text-fg-muted">
                      {`p50 ${formatDuration(test.p50Ms)} · p95 ${formatDuration(test.p95Ms)}`}
                    </div>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 tabular-nums text-xs',
                      test.changePct === null
                        ? 'text-fg-muted'
                        : test.changePct > 0
                          ? 'text-danger'
                          : 'text-success',
                    )}
                  >
                    {test.changePct === null
                      ? 'new'
                      : `${test.changePct > 0 ? '+' : '−'}${String(Math.abs(Math.round(test.changePct)))}%`}
                  </span>
                  {series.length < 2 ? null : (
                    <Sparkline
                      className="hidden shrink-0 sm:inline-flex"
                      points={series}
                      label={`${test.title}, median duration by day`}
                      tone="text-chart-2"
                    />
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
