import React from 'react';
import { Activity, CircleCheck, Flame, ShieldCheck, Sparkline } from '@lupin/ui';
import type { QuarantineEntry } from '../lib/api.js';
import {
  compareWindows,
  formatDelta,
  formatDuration,
  orDash,
  type Comparison,
} from '../lib/insights.js';
import type { AnalyticsTrend, QaGapsResponse, QaScore, RepoScan } from '../lib/qa.js';
import { Delta, Kpi } from './kit.js';
import { changeSentence, trendSeries, type Highlight } from './Highlights.js';

/**
 * Health's figures: the highlights above the list, and the six figures in the fold. Apart from
 * `Dashboard.tsx` so the page stays the page and the figures are read in one place.
 */
export interface Reading<T> {
  value: T | null;
  failure: string | null;
}
export interface Snapshot {
  score: Reading<QaScore>;
  gaps: Reading<QaGapsResponse>;
  scan: Reading<RepoScan>;
  quarantine: Reading<QuarantineEntry[]>;
}
export function band(value: number): 'good' | 'warn' | 'bad' {
  if (value >= 0.6) return 'good';
  if (value >= 0.3) return 'warn';
  return 'bad';
}
const TONE = { good: 'text-success', warn: 'text-warning', bad: 'text-danger' } as const;
function deltaFooter(comparison: Comparison | undefined): React.ReactNode {
  if (comparison === undefined || comparison.delta === null) return 'no earlier window to compare';
  return (
    <>
      <Delta
        text={formatDelta(comparison)}
        verdict={comparison.verdict}
        rising={comparison.delta === 0 ? null : comparison.delta > 0}
      />{' '}
      vs previous window
    </>
  );
}
/**
 * A day-by-day sparkline for one figure, or nothing when fewer than two days have a value —
 * one point has no shape, and a flat line drawn from it would claim a trend.
 */
function spark(
  trend: AnalyticsTrend | null,
  key: 'passRate' | 'runs' | 'avgDurationMs',
  label: string,
  tone: string,
): React.ReactNode {
  const points = (trend?.buckets ?? [])
    .map((bucket) => bucket[key])
    .filter((value): value is number => value !== null);
  if (points.length < 2) return undefined;
  return <Sparkline points={points} label={label} tone={tone} />;
}
export function Figures({
  snapshot,
  trend,
  comparisons,
}: {
  snapshot: Snapshot;
  trend: AnalyticsTrend | null;
  comparisons: Comparison[];
}): React.ReactElement {
  const find = (key: string) => comparisons.find((entry) => entry.key === key);
  const score = snapshot.score.value;
  const scan = snapshot.scan.value;
  const current = trend?.current ?? null;
  // Weighted capabilities only: mobile and test management are optional, and counting them
  // would tell a web service it is missing a device lab.
  const counted = scan?.capabilities.filter((entry) => entry.weight > 0) ?? [];
  const covered = counted.filter((entry) => entry.covered).length;
  return (
    <section
      aria-label="Key figures"
      className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6"
    >
      <Kpi
        data-testid="kpi-health"
        label="QA health"
        value={score === null ? '—' : score.total.toFixed(0)}
        unit="/ 100"
        tone={score === null ? undefined : TONE[band(score.total / 100)]}
        footer={
          score === null
            ? 'score unread'
            : `limited by ${score.cappedBy} at ${score.cappingValue.toFixed(2)}`
        }
      />
      <Kpi
        data-testid="kpi-pass-rate"
        label="Pass rate · this project"
        value={orDash(current?.passRate ?? null, (value) => value.toFixed(1))}
        {...(current?.passRate == null ? {} : { unit: '%' })}
        footer={deltaFooter(find('passRate'))}
        spark={spark(trend, 'passRate', 'Pass rate by day', 'text-chart-line')}
      />
      <Kpi
        data-testid="kpi-runs"
        label="Runs · this project"
        value={current === null ? '—' : String(current.runs)}
        footer={deltaFooter(find('runs'))}
        spark={spark(trend, 'runs', 'Runs by day', 'text-chart-1')}
      />
      <Kpi
        data-testid="kpi-duration"
        label="Avg duration · this project"
        value={orDash(current?.avgDurationMs ?? null, formatDuration)}
        footer={deltaFooter(find('avgDurationMs'))}
        spark={spark(trend, 'avgDurationMs', 'Average duration by day', 'text-chart-2')}
      />
      <Kpi
        data-testid="kpi-flaky"
        label="Flaky tests · this project"
        value={current === null ? '—' : String(current.flakyTests)}
        footer={deltaFooter(find('flakyTests'))}
      />
      <Kpi
        data-testid="kpi-maturity"
        label="QA maturity"
        value={scan === null ? '—' : String(scan.maturity)}
        unit="%"
        footer={
          scan === null
            ? 'repository unscanned'
            : `${String(covered)} of ${String(counted.length)} capabilities`
        }
      />
    </section>
  );
}

/**
 * Health's four highlights, all from what this page already reads: the score as a ring, the
 * pass rate as a line, runs and flaky runs as bars by day. A figure with no reading says so.
 */
export function healthHighlights(
  snapshot: Snapshot,
  trend: AnalyticsTrend | null,
  days: number,
  projectId: string,
): Highlight[] {
  const comparisons = trend === null ? [] : compareWindows(trend.previous, trend.current);
  const find = (key: string) => comparisons.find((entry) => entry.key === key);
  const score = snapshot.score.value;
  const current = trend?.current ?? null;
  const ran = current !== null && current.runs > 0;
  const quiet = `No runs in the last ${String(days)} days.`;
  return [
    {
      id: 'score',
      title: 'Health score',
      Icon: ShieldCheck,
      tone: 'text-chart-1',
      href: `/dashboard/score/${projectId}`,
      value: score === null ? null : score.total.toFixed(0),
      unit: 'of 100',
      sentence: score === null ? 'Not scored yet.' : `Limited by ${score.cappedBy}.`,
      chart:
        score === null ? undefined : { kind: 'ring', value: score.total, label: 'Health score' },
    },
    {
      id: 'pass-rate',
      title: 'Pass rate',
      Icon: CircleCheck,
      tone: 'text-chart-pass',
      href: '/dashboard/analytics',
      value: current?.passRate == null ? null : current.passRate.toFixed(1),
      unit: '%',
      sentence:
        current?.passRate == null
          ? ran
            ? 'No run reached a verdict.'
            : quiet
          : changeSentence(find('passRate'), days),
      chart: { kind: 'line', points: trendSeries(trend, 'passRate'), label: 'Pass rate by day' },
    },
    {
      id: 'runs',
      title: 'Runs',
      Icon: Activity,
      tone: 'text-chart-2',
      href: '/dashboard/runs',
      value: ran ? String(current.runs) : null,
      sentence: ran ? changeSentence(find('runs'), days) : quiet,
      chart: { kind: 'bars', points: trendSeries(trend, 'runs'), label: 'Runs by day' },
    },
    {
      id: 'flaky',
      title: 'Flaky tests',
      Icon: Flame,
      tone: 'text-chart-flaky',
      href: `/dashboard/flaky/${projectId}`,
      value: ran ? String(current.flakyTests) : null,
      sentence: ran ? changeSentence(find('flakyTests'), days) : quiet,
      chart: { kind: 'bars', points: trendSeries(trend, 'flaky'), label: 'Flaky runs by day' },
    },
  ];
}
