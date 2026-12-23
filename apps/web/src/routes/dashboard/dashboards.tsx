import React from 'react';
import { createRoute, Outlet, useRouterState } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { DashboardsList } from '../../components/DashboardsList.js';
import { getDashboards } from '../../lib/dashboards-client.js';

/**
 * The dashboards section (QA OS W6): the index is the list, the child is one dashboard.
 *
 * The list is rendered by the layout rather than by an index child because the flat route
 * tree used here did not match a static `/dashboards` index beside the dynamic child; the
 * layout sees the pathname and renders one or the other, and the detail route stays a child.
 */
function DashboardsLayout(): React.ReactElement {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const load = React.useMemo(() => () => getDashboards(), []);
  return pathname.replace(/\/+$/u, '').endsWith('/dashboards') ? (
    <DashboardsList load={load} />
  ) : (
    <Outlet />
  );
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/dashboards',
  component: DashboardsLayout,
});
