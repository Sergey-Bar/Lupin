import React from 'react';
import { Skeleton, StatusDot, type DotStatus } from '@lupin/ui';
import type { QualityDimensionId, QualityIndex } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { PageBody, PageFrame, PageHeader } from './kit.js';

/**
 * One dimension of the Quality Index, a level down (QA OS W2).
 *
 * The Home panel says the dimension is weak; this page says which reading made it weak, what
 * the window measured, and where that value came from. Every reading is listed, including
 * the ones the install did not measure, so the confidence under the score is explained rather
 * than asserted.
 */
export type QualityIndexLoader = (projectId: string | undefined) => Promise<QualityIndex | null>;

const UNIT: Readonly<Record<string, string>> = {
  percent: '%',
  seconds: 's',
  count: '',
  score: '',
  'per-day': '/day',
};

const TONE = (score: number | null): DotStatus => {
  if (score === null) return 'unknown';
  if (score >= 80) return 'good';
  if (score >= 60) return 'info';
  return 'bad';
};

const valueOf = (value: number | null, unit: string): string =>
  value === null ? 'unknown' : `${String(value)}${UNIT[unit] ?? ''}`;

export function QualityDimensionDetail({
  dimension,
  projectId,
  load,
}: {
  dimension: QualityDimensionId;
  projectId: string | undefined;
  load: QualityIndexLoader;
}): React.ReactElement {
  const index = useResource(() => load(projectId), [load, projectId]);

  if (index.status === 'loading') {
    return (
      <PageFrame data-testid="quality-dimension-page">
        <PageHeader title="Quality dimension" />
        <PageBody>
          <Skeleton data-testid="quality-dimension-loading" className="h-64 w-full" />
        </PageBody>
      </PageFrame>
    );
  }
  if (index.status === 'error') {
    return (
      <PageFrame data-testid="quality-dimension-page">
        <PageHeader title="Quality dimension" />
        <PageBody>
          <p data-testid="quality-dimension-unread" role="status" className="text-sm text-fg-muted">
            Lupin could not read this dimension ({index.message}).
          </p>
        </PageBody>
      </PageFrame>
    );
  }
  if (index.value === null) {
    return (
      <PageFrame data-testid="quality-dimension-page">
        <PageHeader title="Quality dimension" />
        <PageBody>
          <p data-testid="quality-dimension-empty" role="status" className="text-sm text-fg-muted">
            Choose a project to read its Quality Index.
          </p>
        </PageBody>
      </PageFrame>
    );
  }

  const found = index.value.dimensions.find((candidate) => candidate.dimension === dimension);
  if (found === undefined) {
    return (
      <PageFrame data-testid="quality-dimension-page">
        <PageHeader title="Quality dimension" />
        <PageBody>
          <p
            data-testid="quality-dimension-unknown"
            role="status"
            className="text-sm text-fg-muted"
          >
            {dimension} is not one of the six Quality Index dimensions.
          </p>
        </PageBody>
      </PageFrame>
    );
  }

  return (
    <PageFrame data-testid="quality-dimension-page">
      <PageHeader title={found.label} />
      <PageBody className="gap-4">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <StatusDot status={TONE(found.score)} />
          <span data-testid="quality-dimension-score">
            {found.score === null ? 'unknown' : `${found.score.toFixed(1)} / 100`}
          </span>
          <span className="text-fg-muted">
            {Math.round(found.confidence * 100)}% confidence
            {found.delta === null
              ? ' | no previous window'
              : ` | ${found.delta > 0 ? '+' : ''}${found.delta.toFixed(1)} this window`}
          </span>
        </p>

        <section aria-label="Readings" className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Readings</h2>
          <ul data-testid="quality-readings" className="flex flex-col gap-1">
            {found.readings.map((reading) => (
              <li
                key={reading.key}
                className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border py-1 text-sm last:border-b-0"
              >
                <span>
                  {reading.label}:{' '}
                  <span className="font-display tabular-nums">
                    {valueOf(reading.value, reading.unit)}
                  </span>
                  {reading.score === null
                    ? ' (not measured)'
                    : ` (${reading.score.toFixed(1)} / 100)`}
                </span>
                <span className="text-fg-muted">
                  {reading.source} | {reading.window}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {index.value.drivers.length === 0 ? null : (
          <section aria-label="Drivers" className="flex flex-col gap-1">
            <h2 className="text-sm font-semibold">Across the index</h2>
            <ul className="flex flex-col gap-1 text-sm text-fg-muted">
              {index.value.drivers.map((driver) => (
                <li key={`${driver.dimension}:${driver.key}`}>
                  {driver.contribution > 0 ? '+' : ''}
                  {driver.contribution.toFixed(1)} points | {driver.label}
                </li>
              ))}
            </ul>
          </section>
        )}

        <a
          className="text-sm text-fg underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
          href="/dashboard/quality"
        >
          Back to the Quality Index
        </a>
      </PageBody>
    </PageFrame>
  );
}
