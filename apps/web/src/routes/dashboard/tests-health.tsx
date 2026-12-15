import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { TestsHealth, type SmartTagsSource } from '../../components/TestsHealth.js';
import { createQaClient } from '../../lib/qa-client.js';
import { getSmartTags } from '../../lib/smart-tags-client.js';
import { useScope } from '../../hooks/useScope.js';

/** The Tests Health screen (QA OS W3): the smart tags, their reasons and the effective rules. */
export function useSmartTagsSource(): SmartTagsSource {
  return React.useMemo(() => {
    const qa = createQaClient();
    return async (projectId) => {
      const id = projectId ?? (await qa.listProjects())[0]?.id;
      return id === undefined ? null : getSmartTags(id, 7);
    };
  }, []);
}

function TestsHealthPage(): React.ReactElement {
  const { projectId } = useScope();
  const source = useSmartTagsSource();
  return <TestsHealth source={source} projectId={projectId} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/tests/health',
  component: TestsHealthPage,
});
