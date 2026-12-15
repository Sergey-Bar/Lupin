import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { QualityDesk } from '../../components/QualityDesk.js';
import { getQualityDesk } from '../../lib/quality-desk-client.js';

/** The Quality Desk screen (QA OS W4): cases, traceability, plans and exploratory sessions. */
export function useQualityDeskLoad(): () => ReturnType<typeof getQualityDesk> {
  return React.useCallback(() => getQualityDesk(), []);
}

function TestsDeskPage(): React.ReactElement {
  const load = useQualityDeskLoad();
  return <QualityDesk load={load} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/tests/desk',
  component: TestsDeskPage,
});
