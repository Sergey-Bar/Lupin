import { createElement } from 'react';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { Route as rootRoute } from './routes/__root.js';
import { NotFound } from './components/NotFound.js';
import { RouteError } from './components/RouteError.js';
import { navDirection } from './lib/view-transition.js';
import { Route as dashboardRoute } from './routes/dashboard.js';
import { Route as analyticsRoute } from './routes/dashboard/analytics.js';
import { Route as insightsRoute } from './routes/dashboard/insights.js';
import { Route as testsHealthRoute } from './routes/dashboard/tests-health.js';
import { Route as testsDeskRoute } from './routes/dashboard/tests-desk.js';
import { Route as testsCaseRoute } from './routes/dashboard/tests-case.$caseId.js';
import { Route as testsPlanRoute } from './routes/dashboard/tests-plan.$planId.js';
import { Route as testsPerformanceRoute } from './routes/dashboard/tests-performance.js';
import { Route as testsApiQualityRoute } from './routes/dashboard/tests-api-quality.js';
import { Route as testsAccessibilityRoute } from './routes/dashboard/tests-accessibility.js';
import { Route as alertsRoute } from './routes/dashboard/alerts.js';
import { Route as dashboardsRoute } from './routes/dashboard/dashboards.js';
import { Route as dashboardViewRoute } from './routes/dashboard/dashboards.$dashboardId.js';
import { Route as runsListRoute } from './routes/dashboard/index.js';
import { Route as runDetailRoute } from './routes/dashboard/run-detail.js';
import { Route as campaignRoute } from './routes/dashboard/campaign.js';
import { Route as branchRoute } from './routes/dashboard/branch.js';
import { Route as runnerRoute } from './routes/dashboard/runner.js';
import { Route as healthRoute } from './routes/dashboard/health.js';
import { Route as mapRoute } from './routes/dashboard/map.js';
import { Route as toolboxRoute } from './routes/dashboard/toolbox.js';
import { Route as quarantineRoute } from './routes/dashboard/quarantine.js';
import { Route as testHistoryRoute } from './routes/dashboard/test-history.js';
import { Route as scoreRoute } from './routes/dashboard/score.js';
import { FlakyRoute, GapsRoute, HollowRoute, StructureRoute } from './routes/dashboard/gaps.js';
import {
  AccessRoute,
  AuditRoute,
  BriefingRoute,
  DeploymentRoute,
  MembersRoute,
  PairRoute,
  PortfolioRoute,
  RepoHealthRoute,
} from './routes/dashboard/portfolio.js';
import {
  IssuesRoute,
  PrsRoute,
  PullRequestRiskRoute,
  RepoDetailRoute,
  ReposRoute,
} from './routes/dashboard/github.js';
import { Route as reportsRoute } from './routes/dashboard/reports.js';
import { Route as nowRoute } from './routes/dashboard/now.js';
import { Route as forPersonaRoute } from './routes/dashboard/for-persona.js';
import { Route as metricRoute } from './routes/dashboard/metric.js';
import { Route as qualityRoute } from './routes/dashboard/quality.js';
import { Route as qualityDimensionRoute } from './routes/dashboard/quality.$dimension.js';
import {
  AgentsRoute,
  AiCodeRoute,
  DeliveryRoute,
  Repo360Route,
  SupplyChainRoute,
} from './routes/dashboard/scorecards.js';
import {
  SettingsAccessRoute,
  SettingsAppearanceRoute,
  SettingsAuditRoute,
  SettingsDeploymentRoute,
  SettingsMembersRoute,
  SettingsReportsRoute,
  SettingsProjectsRoute,
  SettingsQualityGatesRoute,
  SettingsAiRoute,
  SettingsIntegrationsRoute,
  SettingsIdentityRoute,
  SettingsMarketplaceRoute,
  SettingsSessionsRoute,
} from './routes/dashboard/settings.js';
import { SetupRoute } from './routes/dashboard/setup.js';

const dashboardsTree = dashboardsRoute.addChildren([dashboardViewRoute]);

const dashboardTree = dashboardRoute.addChildren([
  nowRoute,
  forPersonaRoute,
  metricRoute,
  qualityRoute,
  qualityDimensionRoute,
  BriefingRoute,
  PortfolioRoute,
  RepoHealthRoute,
  Repo360Route,
  AccessRoute,
  MembersRoute,
  AuditRoute,
  DeploymentRoute,
  PairRoute,
  reportsRoute,
  insightsRoute,
  testsHealthRoute,
  testsDeskRoute,
  testsCaseRoute,
  testsPlanRoute,
  testsPerformanceRoute,
  testsApiQualityRoute,
  testsAccessibilityRoute,
  alertsRoute,
  dashboardsTree,
  runsListRoute,
  runDetailRoute,
  campaignRoute,
  branchRoute,
  runnerRoute,
  healthRoute,
  mapRoute,
  toolboxRoute,
  analyticsRoute,
  quarantineRoute,
  testHistoryRoute,
  scoreRoute,
  GapsRoute,
  HollowRoute,
  FlakyRoute,
  StructureRoute,
  SupplyChainRoute,
  DeliveryRoute,
  AiCodeRoute,
  AgentsRoute,
  PrsRoute,
  PullRequestRiskRoute,
  IssuesRoute,
  ReposRoute,
  RepoDetailRoute,
  SettingsAppearanceRoute,
  SettingsReportsRoute,
  SettingsAccessRoute,
  SettingsMembersRoute,
  SettingsAuditRoute,
  SettingsDeploymentRoute,
  SettingsProjectsRoute,
  SettingsQualityGatesRoute,
  SettingsAiRoute,
  SettingsIntegrationsRoute,
  SettingsIdentityRoute,
  SettingsSessionsRoute,
  SettingsMarketplaceRoute,
  SetupRoute,
]);

/**
 * Exported so `route-manifest.test.ts` can assert the manifest against the routes
 * that are actually registered.
 *
 * Keeping this private meant the manifest was only ever checked against itself:
 * `isApplicationPath` is defined in the module under test, so a test comparing the
 * manifest to it proves the manifest agrees with the manifest. A route could sit in
 * this tree while being absent from the manifest, and nothing would fail — which is
 * what happened to `/dashboard/quarantine` (ledger W-8).
 *
 * No index route. `/` is handled by `rootRoute`'s `beforeLoad`, which redirects
 * to the command center. A child declared with `path: '/'` made `/` match twice —
 * that child and the root — and a rendered redirect between two matching routes is
 * a cycle; see the comment in `routes/__root.tsx`.
 *
 * **No login route.** Signing in happens on the Access page (the installation key or an access
 * token) or at the identity provider (OIDC, Cloudflare Access), and the API's guards decide
 * what a caller may do. A separate `/login` page and its `AuthGuard` are gone rather than
 * unreachable, so there is no second way in to keep in step with the first.
 */
export const routeTree = rootRoute.addChildren([dashboardTree]);

export const router = createRouter({
  routeTree,
  defaultViewTransition: true,
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: RouteError,
});

// A hidden tab cannot run a view transition: the browser skips it and rejects a promise the
// router never awaits. Swap the page directly there; nobody is looking at the animation.
// Which way the page moves: set before the transition snapshots, read by motion.css.
router.subscribe('onBeforeNavigate', ({ fromLocation, toLocation }) => {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset['nav'] = navDirection(
    fromLocation?.pathname,
    toLocation.pathname,
  );
});

const startTransition = router.startViewTransition;
router.startViewTransition = (update) =>
  typeof document !== 'undefined' && document.hidden ? update() : startTransition(update);

export function MemoryRouter({
  initialEntries = ['/'],
}: {
  initialEntries?: string[];
} = {}) {
  const memoryRouter = createRouter({
    routeTree,
    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: RouteError,
    history: createMemoryHistory({ initialEntries }),
  });
  return createElement(RouterProvider, { router: memoryRouter, context: {} });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
