import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { CaseDetailView } from '../../components/CaseDetailView.js';
import { getCaseDetail } from '../../lib/quality-desk-client.js';

function CasePage(): React.ReactElement {
  const { caseId } = Route.useParams();
  return <CaseDetailView caseId={caseId} load={getCaseDetail} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/tests/cases/$caseId',
  component: CasePage,
});
