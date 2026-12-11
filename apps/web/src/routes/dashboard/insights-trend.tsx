import React from 'react';
import { DailyBars } from '../../components/DailyBars.js';
import { Highlights } from '../../components/Highlights.js';
import { Panel } from '../../components/kit.js';
import type { Resource } from '../../hooks/useResource.js';
import type { AnalyticsTrend } from '../../lib/qa.js';
import { testHighlights } from './test-highlights.js';

/**
 * The Tests highlights, once this project's trend is read. The trend is a rollup refreshed every
 * few minutes while `liveRuns` is counted now, so a rollup that still reads no run under live
 * runs is held back rather than shown saying "no runs" beneath a band that counts them.
 */
export function TrendHighlights({
  trend,
  days,
  liveRuns,
}: {
  trend: Resource<AnalyticsTrend>;
  days: string;
  liveRuns: number;
}): React.ReactElement | null {
  if (trend.status !== 'ready') return null;
  if (trend.value.current.runs === 0 && liveRuns > 0) return null;
  return <Highlights items={testHighlights(trend.value, Number(days))} />;
}

/** Failed results per day, once the trend is read. */
export function FailedPerDay({
  trend,
  days,
}: {
  trend: Resource<AnalyticsTrend>;
  days: string;
}): React.ReactElement | null {
  if (trend.status !== 'ready') return null;
  return (
    <Panel title={`Failed results per day · last ${days} days`} data-testid="flaky-trend">
      <DailyBars
        days={trend.value.buckets.map((bucket) => ({ date: bucket.date, value: bucket.failed }))}
        label="Failed results per day"
        tone="text-chart-fail"
      />
    </Panel>
  );
}
