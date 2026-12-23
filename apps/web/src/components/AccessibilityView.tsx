import React from 'react';
import { Skeleton } from '@lupin/ui';
import type { AccessibilitySummary } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { PageShell } from './PageShell.js';

/**
 * Accessibility findings (QA OS W5): open findings by severity, rule and page.
 *
 * A suppressed or accepted row past its expiry is counted as open by the API, so the totals
 * here are the ones the health grade uses. A page with no finding is absent rather than a
 * zero row: axe did not report on it, which is a different statement.
 */
export type AccessibilitySource = (
  projectId: string | undefined,
) => Promise<AccessibilitySummary | null>;

const SEVERITY = ['critical', 'high', 'medium', 'low', 'info'] as const;

export function AccessibilityView({
  source,
  projectId,
}: {
  source: AccessibilitySource;
  projectId: string | undefined;
}): React.ReactElement {
  const summary = useResource(() => source(projectId), [source, projectId]);
  if (summary.status === 'loading') {
    return (
      <PageShell title="Accessibility" testId="accessibility-page">
        <Skeleton data-testid="accessibility-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (summary.status === 'error') {
    return (
      <PageShell title="Accessibility" testId="accessibility-page">
        <p data-testid="accessibility-unread" role="status" className="text-sm text-fg-muted">
          Lupin could not read the accessibility findings ({summary.message}).
        </p>
      </PageShell>
    );
  }
  const value = summary.value;
  if (value === null) {
    return (
      <PageShell title="Accessibility" testId="accessibility-page">
        <p data-testid="accessibility-empty" role="status" className="text-sm text-fg-muted">
          No project is selected, so there are no accessibility findings to read.
        </p>
      </PageShell>
    );
  }
  return (
    <PageShell title="Accessibility" testId="accessibility-page">
      <p className="text-sm text-fg-muted">
        Open findings on {value.branch}; a suppression past its expiry counts as open.
      </p>
      <ul data-testid="accessibility-totals" className="flex flex-wrap gap-2 text-sm">
        {SEVERITY.map((severity) => (
          <li
            key={severity}
            data-testid={`accessibility-total-${severity}`}
            className="rounded-full border border-border px-2 py-0.5"
          >
            {severity}: {value.totals[severity]}
          </li>
        ))}
      </ul>
      {value.rows.length === 0 ? (
        <p className="text-sm text-fg-muted">
          No accessibility finding is recorded on this branch.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-start text-sm">
            <caption className="sr-only">Accessibility findings by rule and page</caption>
            <thead className="border-b border-border text-xs text-fg-muted">
              <tr>
                <th scope="col" className="p-2 text-start">
                  Rule
                </th>
                <th scope="col" className="p-2 text-start">
                  Severity
                </th>
                <th scope="col" className="p-2 text-start">
                  Page
                </th>
                <th scope="col" className="p-2 text-start">
                  Open
                </th>
                <th scope="col" className="p-2 text-start">
                  Accepted
                </th>
                <th scope="col" className="p-2 text-start">
                  Suppressed
                </th>
              </tr>
            </thead>
            <tbody>
              {value.rows.map((row) => (
                <tr
                  key={`${row.ruleId}:${row.severity}:${row.path ?? ''}`}
                  data-testid={`accessibility-row-${row.ruleId}`}
                  className="border-b border-border last:border-b-0"
                >
                  <th scope="row" className="p-2 text-start font-medium">
                    {row.ruleId}
                  </th>
                  <td className="p-2">{row.severity}</td>
                  <td className="max-w-64 truncate p-2 text-fg-muted">{row.path ?? 'unknown'}</td>
                  <td className="p-2 tabular-nums">{row.open}</td>
                  <td className="p-2 tabular-nums">{row.accepted}</td>
                  <td className="p-2 tabular-nums">{row.suppressed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageShell>
  );
}
