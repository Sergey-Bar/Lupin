import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { ApiQualityView, type ApiQualitySource } from '../../components/ApiQualityView.js';
import { createQaClient } from '../../lib/qa-client.js';
import { getApiQuality } from '../../lib/api-quality-client.js';
import { useScope } from '../../hooks/useScope.js';

/** API collections (QA OS W5), reached from Tests. */
export function useApiQualitySource(): ApiQualitySource {
  return React.useMemo(() => {
    const qa = createQaClient();
    return async (projectId) => {
      const id = projectId ?? (await qa.listProjects())[0]?.id;
      return id === undefined ? null : getApiQuality(id, 7);
    };
  }, []);
}

function TestsApiQualityPage(): React.ReactElement {
  const { projectId } = useScope();
  const source = useApiQualitySource();
  return <ApiQualityView source={source} projectId={projectId} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/tests/api-quality',
  component: TestsApiQualityPage,
});
