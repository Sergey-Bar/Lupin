import React from 'react';
import { createRoute, useNavigate } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { PageBody, PageFrame, PageHeader } from '../../components/kit.js';
import { QualityIndexPanel, type QualityIndexSource } from '../../components/QualityIndexPanel.js';
import { createQaClient } from '../../lib/qa-client.js';
import { getQualityIndex, getQualityPortfolio } from '../../lib/quality-client.js';
import { QualityPortfolioSummary } from '../../components/QualityPortfolioSummary.js';
import { useScope } from '../../hooks/useScope.js';

/**
 * The Quality Index in full (W2): the composite, six dimensions, drivers and the next action.
 *
 * Home draws the same panel; this route is where a link and a bookmark land, and where the
 * dimension rows open. The project is the scope chosen in the sidebar, so a link shared in a
 * message opens the same project when the reader's scope is the same.
 */
export function useQualityIndexSource(): QualityIndexSource {
  return React.useMemo(() => {
    const qa = createQaClient();
    return async (projectId) => {
      const id = projectId ?? (await qa.listProjects())[0]?.id;
      return id === undefined ? null : getQualityIndex(id, 7);
    };
  }, []);
}

function QualityPage(): React.ReactElement {
  const navigate = useNavigate();
  const { projectId } = useScope();
  const source = useQualityIndexSource();
  const portfolio = React.useCallback(() => getQualityPortfolio(7), []);
  return (
    <PageFrame data-testid="quality-page">
      <PageHeader title="Quality index" />
      <PageBody className="gap-4">
        <QualityIndexPanel
          load={source}
          projectId={projectId}
          navigate={(to) => void navigate({ to })}
        />
        <QualityPortfolioSummary load={portfolio} />
        <nav aria-label="More quality views" className="flex flex-wrap gap-4 text-sm">
          <a
            className="text-fg underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
            href="/dashboard/alerts"
          >
            Alerts
          </a>
          <a
            className="text-fg underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
            href="/dashboard/dashboards"
          >
            Dashboards
          </a>
        </nav>
      </PageBody>
    </PageFrame>
  );
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/quality',
  component: QualityPage,
});
