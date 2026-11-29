import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { lazyPage } from '../../components/lazy-page.js';
import { createQaClient } from '../../lib/qa-client.js';

// The page loads when a campaign is opened: no measured route draws it, so it stays out of
// the first bundle the rendering budget times.
const CampaignPage = lazyPage(() => import('./campaign-page.js'), 'CampaignPage');

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/runs/campaign/$campaignId',
  component: () => {
    const { campaignId } = Route.useParams();
    return <CampaignPage id={campaignId} qa={createQaClient()} />;
  },
});
