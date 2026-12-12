import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { QUALITY_DIMENSION_IDS, type QualityDimensionId } from '@lupin/shared-contracts';
import { Route as dashboardRoute } from '../dashboard.js';
import { QualityDimensionDetail } from '../../components/QualityDimensionDetail.js';
import { PageBody, PageFrame, PageHeader } from '../../components/kit.js';
import { useScope } from '../../hooks/useScope.js';
import { useQualityIndexSource } from './quality.js';

/** Only the six ids the contract declares; a made-up path is not a dimension. */
function dimensionOf(value: string): QualityDimensionId | null {
  return (QUALITY_DIMENSION_IDS as readonly string[]).includes(value)
    ? (value as QualityDimensionId)
    : null;
}

function QualityDimensionRoute(): React.ReactElement {
  const { dimension } = Route.useParams();
  const { projectId } = useScope();
  const load = useQualityIndexSource();
  const parsed = dimensionOf(dimension);
  if (parsed === null) {
    return (
      <PageFrame data-testid="quality-dimension-page">
        <PageHeader visibleTitle title="Quality dimension" />
        <PageBody>
          <p role="status" className="text-sm text-fg-muted">
            {dimension} is not one of the six Quality Index dimensions.
          </p>
        </PageBody>
      </PageFrame>
    );
  }
  return <QualityDimensionDetail dimension={parsed} projectId={projectId} load={load} />;
}

export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/quality/$dimension',
  component: QualityDimensionRoute,
});
