import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { PerformanceTrend, type PerformanceSource } from '../../components/PerformanceTrend.js';
import { createQaClient } from '../../lib/qa-client.js';
import { getPerformanceTrend } from '../../lib/performance-client.js';
import { useScope } from '../../hooks/useScope.js';

/** Test durations (QA OS W5), reached from Tests. */
export function usePerformanceSource(): PerformanceSource {
  return React.useMemo(() => {
    const qa = createQaClient();
    return async (projectId) => {
      const id = projectId ?? (await qa.listProjects())[0]?.id;
      return id === undefined ? null : getPerformanceTrend(id, 7);
    };
  }, []);
}

function TestsPerformancePage(): React.ReactElement {
  const { projectId } = useScope();
  const source = usePerformanceSource();
  return <PerformanceTrend source={source} projectId={projectId} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/tests/performance',
  component: TestsPerformancePage,
});
