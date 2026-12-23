import React from 'react';
import { Skeleton } from '@lupin/ui';
import type { ApiQuality } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { PageShell } from './PageShell.js';

/**
 * API quality (QA OS W5): each collection recipe that ran, its assertion pass rate and p95.
 *
 * A pass rate is assertion-level, not run-level; the page says so instead of rounding a
 * half-failing collection up to a green run. A collection with no test in the window is not
 * listed at all, because 0/0 is not a pass.
 */
export type ApiQualitySource = (projectId: string | undefined) => Promise<ApiQuality | null>;

export function ApiQualityView({
  source,
  projectId,
}: {
  source: ApiQualitySource;
  projectId: string | undefined;
}): React.ReactElement {
  const quality = useResource(() => source(projectId), [source, projectId]);
  if (quality.status === 'loading') {
    return (
      <PageShell title="API quality" testId="api-quality-page">
        <Skeleton data-testid="api-quality-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (quality.status === 'error') {
    return (
      <PageShell title="API quality" testId="api-quality-page">
        <p data-testid="api-quality-unread" role="status" className="text-sm text-fg-muted">
          Lupin could not read API quality ({quality.message}).
        </p>
      </PageShell>
    );
  }
  const value = quality.value;
  if (value === null) {
    return (
      <PageShell title="API quality" testId="api-quality-page">
        <p data-testid="api-quality-empty" role="status" className="text-sm text-fg-muted">
          No project is selected, so there are no API collections to read.
        </p>
      </PageShell>
    );
  }
  return (
    <PageShell title="API quality" testId="api-quality-page">
      <p className="text-sm text-fg-muted">
        Assertion pass rate and p95 response time, by collection recipe, in the {value.window}{' '}
        window.
      </p>
      {value.collections.length === 0 ? (
        <p className="text-sm text-fg-muted">No API collection recipe ran in this window.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-start text-sm">
            <caption className="sr-only">API collections and their assertion pass rates</caption>
            <thead className="border-b border-border text-xs text-fg-muted">
              <tr>
                <th scope="col" className="p-2 text-start">
                  Recipe
                </th>
                <th scope="col" className="p-2 text-start">
                  Runs
                </th>
                <th scope="col" className="p-2 text-start">
                  Assertions
                </th>
                <th scope="col" className="p-2 text-start">
                  Pass rate
                </th>
                <th scope="col" className="p-2 text-start">
                  p95
                </th>
                <th scope="col" className="p-2 text-start">
                  Last run
                </th>
              </tr>
            </thead>
            <tbody>
              {value.collections.map((collection) => (
                <tr
                  key={collection.recipe}
                  data-testid={`api-quality-row-${collection.recipe}`}
                  className="border-b border-border last:border-b-0"
                >
                  <th scope="row" className="p-2 text-start font-medium">
                    {collection.recipe}
                  </th>
                  <td className="p-2 tabular-nums">{collection.runs}</td>
                  <td className="p-2 tabular-nums">
                    {collection.passed}/{collection.tests}
                  </td>
                  <td className="p-2 tabular-nums">{Math.round(collection.passRate * 100)}%</td>
                  <td className="p-2 tabular-nums">
                    {collection.p95Ms === null ? 'unknown' : `${collection.p95Ms} ms`}
                  </td>
                  <td className="p-2 text-fg-muted">
                    {collection.lastRunAt === null ? 'unknown' : collection.lastRunAt.slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageShell>
  );
}
