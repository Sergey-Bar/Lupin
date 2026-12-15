import React from 'react';
import { Skeleton } from '@lupin/ui';
import type { TestPerformanceResponse } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { PageBody, PageFrame, PageHeader } from './kit.js';

/**
 * Duration trends per test (QA OS W5): p50, p95, p99 and the comparison with the test's own
 * previous window. A regression chip appears only when both windows had enough samples; the
 * ratio is shown beside it so a reader can see how large the change is, not just that it is
 * over the line.
 */
export type PerformanceSource = (
  projectId: string | undefined,
) => Promise<TestPerformanceResponse | null>;

export function PerformanceTrend({
  source,
  projectId,
}: {
  source: PerformanceSource;
  projectId: string | undefined;
}): React.ReactElement {
  const trend = useResource(() => source(projectId), [source, projectId]);
  if (trend.status === 'loading') {
    return <Skeleton data-testid="performance-trend-loading" className="h-64 w-full" />;
  }
  if (trend.status === 'error') {
    return (
      <p data-testid="performance-trend-unread" role="status" className="text-sm text-fg-muted">
        Lupin could not read the duration trend ({trend.message}).
      </p>
    );
  }
  const value = trend.value;
  if (value === null) {
    return (
      <p data-testid="performance-trend-empty" role="status" className="text-sm text-fg-muted">
        Choose a project to read its test durations.
      </p>
    );
  }
  return (
    <PageFrame data-testid="performance-trend-page">
      <PageHeader title="Test performance" />
      <PageBody className="gap-4">
        {value.tests.length === 0 ? (
          <p className="text-sm text-fg-muted">
            No test carried a duration in this window. The window is {value.window}.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full text-start text-sm">
              <caption className="sr-only">
                Test duration percentiles and regressions in the {value.window} window
              </caption>
              <thead className="border-b border-border text-xs text-fg-muted">
                <tr>
                  <th scope="col" className="p-2 text-start">
                    Test
                  </th>
                  <th scope="col" className="p-2 text-start">
                    p50
                  </th>
                  <th scope="col" className="p-2 text-start">
                    p95
                  </th>
                  <th scope="col" className="p-2 text-start">
                    p99
                  </th>
                  <th scope="col" className="p-2 text-start">
                    Previous p95
                  </th>
                  <th scope="col" className="p-2 text-start">
                    Change
                  </th>
                </tr>
              </thead>
              <tbody>
                {value.tests.map((test) => (
                  <tr
                    key={test.testId}
                    data-testid={`performance-row-${test.testId}`}
                    className="border-b border-border last:border-b-0"
                  >
                    <th scope="row" className="max-w-64 truncate p-2 text-start font-medium">
                      {test.title}
                    </th>
                    <td className="p-2 tabular-nums">{test.p50Ms ?? 'unknown'}</td>
                    <td className="p-2 tabular-nums">{test.p95Ms ?? 'unknown'}</td>
                    <td className="p-2 tabular-nums">{test.p99Ms ?? 'unknown'}</td>
                    <td className="p-2 tabular-nums">{test.previousP95Ms ?? 'none'}</td>
                    <td className="p-2">
                      {test.changeRatio === null ? (
                        <span className="text-fg-muted">needs more samples</span>
                      ) : (
                        <span className="flex items-center gap-2">
                          <span className="tabular-nums">{test.changeRatio.toFixed(2)}x</span>
                          {test.regression ? (
                            <span
                              data-testid={`performance-regression-${test.testId}`}
                              className="rounded-full border border-danger px-2 py-0.5 text-xs text-danger"
                            >
                              regression
                            </span>
                          ) : null}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>
    </PageFrame>
  );
}
