import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardsRoute } from './dashboards.js';
import { DashboardViewPage } from '../../components/DashboardViewPage.js';
import { getDashboard } from '../../lib/dashboards-client.js';

function DashboardPage(): React.ReactElement {
  const { dashboardId } = Route.useParams();
  return <DashboardViewPage dashboardId={dashboardId} load={getDashboard} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardsRoute,
  path: '$dashboardId',
  component: DashboardPage,
});
