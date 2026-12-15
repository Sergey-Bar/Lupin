import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { AccessibilityView, type AccessibilitySource } from '../../components/AccessibilityView.js';
import { createQaClient } from '../../lib/qa-client.js';
import { getAccessibility } from '../../lib/accessibility-client.js';
import { useScope } from '../../hooks/useScope.js';

/** Accessibility findings (QA OS W5), reached from Tests. */
export function useAccessibilitySource(): AccessibilitySource {
  return React.useMemo(() => {
    const qa = createQaClient();
    return async (projectId) => {
      const id = projectId ?? (await qa.listProjects())[0]?.id;
      return id === undefined ? null : getAccessibility(id, 'main');
    };
  }, []);
}

function TestsAccessibilityPage(): React.ReactElement {
  const { projectId } = useScope();
  const source = useAccessibilitySource();
  return <AccessibilityView source={source} projectId={projectId} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/tests/accessibility',
  component: TestsAccessibilityPage,
});
