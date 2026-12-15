import React from 'react';
import { Skeleton } from '@lupin/ui';
import type { DashboardView } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { Bdi, UserText } from './Bidi.js';
import { PageShell } from './PageShell.js';

/**
 * Saved dashboards (QA OS W6). Each row opens the dashboard, which lists its widgets; a
 * dashboard with no widget is shown as empty rather than hidden, because it is still a saved
 * address somebody may be editing.
 */
export type DashboardsSource = () => Promise<DashboardView[]>;

export function DashboardsList({ load }: { load: DashboardsSource }): React.ReactElement {
  const dashboards = useResource(() => load(), [load]);
  if (dashboards.status === 'loading') {
    return (
      <PageShell title="Dashboards" testId="dashboards-page">
        <Skeleton data-testid="dashboards-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (dashboards.status === 'error') {
    return (
      <PageShell title="Dashboards" testId="dashboards-page">
        <p data-testid="dashboards-unread" role="status" className="text-sm text-fg-muted">
          Lupin could not read the dashboards ({dashboards.message}).
        </p>
      </PageShell>
    );
  }
  const value = dashboards.value;
  return (
    <PageShell title="Dashboards" testId="dashboards-page">
      {value.length === 0 ? (
        <p className="text-sm text-fg-muted">No dashboard has been saved in this workspace.</p>
      ) : (
        <ul data-testid="dashboards-list" className="flex flex-col gap-2">
          {value.map((dashboard) => (
            <li
              key={dashboard.id}
              className="rounded-lg border border-border bg-surface p-3 text-sm"
            >
              <a
                className="font-medium text-fg underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
                href={`/dashboard/dashboards/${dashboard.id}`}
              >
                <UserText>{dashboard.name}</UserText>
              </a>
              <span className="ms-2 text-fg-muted">
                <Bdi>{dashboard.slug}</Bdi> | {dashboard.config.widgets.length} widget(s)
              </span>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
