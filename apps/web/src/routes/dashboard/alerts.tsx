import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { Alerts, type AlertsApi } from '../../components/Alerts.js';
import { createAlertRule, getAlertEvents, getAlertRules } from '../../lib/alerts-client.js';
import { useScope } from '../../hooks/useScope.js';

/** Alert rules and transitions (QA OS W6), reached from the Quality page. */
export function useAlertsApi(): AlertsApi {
  return React.useMemo(
    () => ({ rules: getAlertRules, events: getAlertEvents, create: createAlertRule }),
    [],
  );
}

function AlertsPage(): React.ReactElement {
  const { projectId } = useScope();
  const api = useAlertsApi();
  return <Alerts api={api} projectId={projectId} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/alerts',
  component: AlertsPage,
});
