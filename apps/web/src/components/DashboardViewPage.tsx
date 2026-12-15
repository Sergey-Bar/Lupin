import React from 'react';
import { Skeleton } from '@lupin/ui';
import type { DashboardView } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { Bdi, UserText } from './Bidi.js';
import { PageShell } from './PageShell.js';

/**
 * One saved dashboard (QA OS W6): its widgets, rendered as what they are.
 *
 * A markdown widget shows its text. A metric widget links to that metric page; the dashboard
 * route does not re-implement the metric charts, so a widget is a named reference with its
 * configuration rather than a second renderer that could disagree with the metric page.
 */
export type DashboardSource = (id: string) => Promise<DashboardView | null>;

export function DashboardViewPage({
  dashboardId,
  load,
}: {
  dashboardId: string;
  load: DashboardSource;
}): React.ReactElement {
  const dashboard = useResource(() => load(dashboardId), [load, dashboardId]);
  if (dashboard.status === 'loading') {
    return (
      <PageShell title="Dashboard" testId="dashboard-view-page">
        <Skeleton data-testid="dashboard-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (dashboard.status === 'error') {
    return (
      <PageShell title="Dashboard" testId="dashboard-view-page">
        <p data-testid="dashboard-unread" role="status" className="text-sm text-fg-muted">
          Lupin could not read this dashboard ({dashboard.message}).
        </p>
      </PageShell>
    );
  }
  const value = dashboard.value;
  if (value === null) {
    return (
      <PageShell title="Dashboard" testId="dashboard-view-page">
        <p data-testid="dashboard-empty" role="status" className="text-sm text-fg-muted">
          No such dashboard in this workspace.
        </p>
      </PageShell>
    );
  }
  return (
    <PageShell title={value.name} testId="dashboard-view-page">
      <p className="text-sm text-fg-muted">{value.slug}</p>
      {value.config.widgets.length === 0 ? (
        <p className="text-sm text-fg-muted">This dashboard has no widget yet.</p>
      ) : (
        <ul data-testid="dashboard-widgets" className="flex flex-col gap-3">
          {value.config.widgets.map((widget) => (
            <li
              key={widget.id}
              data-testid={`dashboard-widget-${widget.id}`}
              className="rounded-lg border border-border bg-surface p-3"
            >
              <h2 className="text-sm font-semibold">
                <UserText>{widget.title}</UserText>
              </h2>
              <p className="text-xs text-fg-muted">{widget.type}</p>
              {widget.type === 'markdown' ? (
                <UserText as="p" className="mt-2 whitespace-pre-wrap text-sm">
                  {widget.markdown ?? ''}
                </UserText>
              ) : widget.metric === undefined || widget.metric === null ? (
                <p className="mt-2 text-sm text-fg-muted">No metric is selected.</p>
              ) : (
                <a
                  className="mt-2 inline-block text-sm text-fg underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
                  href={`/dashboard/metric/${encodeURIComponent(widget.metric)}`}
                >
                  <Bdi>{widget.metric}</Bdi>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
