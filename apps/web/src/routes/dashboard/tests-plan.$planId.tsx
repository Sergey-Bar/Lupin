import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { PlanExecution, type PlanExecutionSource } from '../../components/PlanExecution.js';
import { getPlan, recordManualResult, startManualRun } from '../../lib/quality-desk-client.js';

const source: PlanExecutionSource = {
  load: getPlan,
  start: startManualRun,
  record: (runId, caseId, status) => recordManualResult(runId, caseId, status),
};

function PlanPage(): React.ReactElement {
  const { planId } = Route.useParams();
  return <PlanExecution planId={planId} source={source} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/tests/plans/$planId',
  component: PlanPage,
});
