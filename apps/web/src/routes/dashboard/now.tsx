import React from 'react';
import { createRoute, useNavigate } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { CockpitPage, type CockpitSources } from '../../components/Cockpit.js';
import { defaultApiClient } from '../../lib/api.js';
import { createHealthClient } from '../../lib/health-client.js';
import { createNotificationsClient } from '../../lib/notifications-client.js';
import { createQaClient } from '../../lib/qa-client.js';
import { createGithubClient } from '../../lib/github-client.js';
import { getSelfChecks } from '../../lib/self-checks-client.js';
import { getPulse } from '../../lib/pulse-client.js';
import { getQualityIndex, getQualityIndexHistory } from '../../lib/quality-client.js';
import { useScope } from '../../hooks/useScope.js';

/**
 * The sources Home reads, as one object.
 *
 * Exported because the persona route (`/dashboard/for/:persona`) renders the same page: a
 * second copy of these loaders would be a second reader of the same endpoints, which is the
 * defect the persona wave exists to remove.
 */
export function useCockpitSources(): CockpitSources {
  return React.useMemo<CockpitSources>(() => {
    const health = createHealthClient();
    const notifications = createNotificationsClient();
    const qa = createQaClient();
    const github = createGithubClient();
    return {
      // The hero's verdict: the chosen project, else the first registered one.
      readiness: async (projectId) => {
        const id = projectId ?? (await qa.listProjects())[0]?.id;
        if (id === undefined) throw new Error('not found');
        return qa.getReadiness(id, 7);
      },
      // Triage: the failures of the last 14 days grouped by root cause, server-side.
      clusters: async (projectId) => (await qa.getInsights(14, projectId)).failureClusters,
      // Release: failed results per day. The trend is the workspace's, so it takes no project.
      trend: async () =>
        (await qa.getTrend(14)).buckets.map((bucket) => ({
          date: bucket.date,
          failed: bucket.failed,
        })),
      // The week's briefing: the chosen repository's, or the portfolio's with none chosen.
      briefing: (projectId) => health.getBriefing(projectId ?? null, { days: 7 }),
      // Release sign-off for the chosen project (plan Wave 1 task 5).
      signoff: { list: (id) => qa.listSignoffs(id), record: (id, body) => qa.signOff(id, body) },
      // Better or worse than the week before, for the same project the verdict reads (task 15).
      pulse: async (projectId) => {
        const id = projectId ?? (await qa.listProjects())[0]?.id;
        return id === undefined ? null : getPulse(id, 7);
      },
      // The six-dimension index (QA OS W2): the same project the verdict reads.
      quality: async (projectId) => {
        const id = projectId ?? (await qa.listProjects())[0]?.id;
        return id === undefined ? null : getQualityIndex(id, 7);
      },
      qualityTrend: async (projectId) => {
        const id = projectId ?? (await qa.listProjects())[0]?.id;
        return id === undefined ? null : getQualityIndexHistory(id, 30, '7d');
      },
      attention: {
        runs: () => defaultApiClient.getRuns(),
        portfolio: () => health.getPortfolio(),
        deliveries: () => notifications.listDeliveries(),
        retryRun: (runId, scope) => defaultApiClient.retryRun(runId, undefined, { scope }),
        pulls: async () => (await github.listPulls({ state: 'open', limit: 50 })).items,
        // What the install noticed about itself (plan 1795712849115 task 16).
        selfChecks: async () => (await getSelfChecks()).items,
      },
    };
  }, []);
}

/** Home's frame, shared by `/dashboard/now` and `/dashboard/for/:persona`. */
export function NowPage(): React.ReactElement {
  const navigate = useNavigate();
  const { projectId } = useScope();
  const sources = useCockpitSources();
  return (
    <CockpitPage sources={sources} navigate={(to) => void navigate({ to })} projectId={projectId} />
  );
}

/**
 * The landing page: is the product better or worse than before, and what needs you. `/` lands
 * here. Which project it is about is the scope chosen in the sidebar; `?project=` names it.
 */
export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/now',
  validateSearch: (search: Record<string, unknown>): { project?: string } =>
    typeof search['project'] === 'string' && search['project'] !== ''
      ? { project: search['project'].slice(0, 100) }
      : {},
  component: NowPage,
});
