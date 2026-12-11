import { CircleAlert, CircleCheck, ListChecks, Timer } from '@lupin/ui';
import { changeSentence, trendSeries, type Highlight } from '../../components/Highlights.js';
import { compareWindows, formatDuration } from '../../lib/insights.js';
import type { AnalyticsTrend } from '../../lib/qa.js';

/**
 * The Tests highlights, from this project's trend: the pass rate and the average duration as
 * lines, the tests run and the tests failed as bars by day. A window with no run says so.
 */
export function testHighlights(trend: AnalyticsTrend, days: number): Highlight[] {
  const comparisons = compareWindows(trend.previous, trend.current);
  const find = (key: string) => comparisons.find((entry) => entry.key === key);
  const { current } = trend;
  const ran = current.runs > 0;
  const quiet = `No runs in the last ${String(days)} days.`;
  return [
    {
      id: 'pass-rate',
      title: 'Pass rate',
      Icon: CircleCheck,
      tone: 'text-chart-pass',
      href: '/dashboard/analytics',
      value: current.passRate === null ? null : current.passRate.toFixed(1),
      unit: '%',
      sentence:
        current.passRate === null
          ? ran
            ? 'No run reached a verdict.'
            : quiet
          : changeSentence(find('passRate'), days),
      chart: { kind: 'line', points: trendSeries(trend, 'passRate'), label: 'Pass rate by day' },
    },
    {
      id: 'tests',
      title: 'Tests run',
      Icon: ListChecks,
      tone: 'text-chart-2',
      href: '/dashboard/runs',
      value: ran ? String(current.tests) : null,
      sentence: ran ? changeSentence(find('tests'), days) : quiet,
      chart: { kind: 'bars', points: trendSeries(trend, 'tests'), label: 'Tests run by day' },
    },
    {
      id: 'failed',
      title: 'Failed tests',
      Icon: CircleAlert,
      tone: 'text-chart-fail',
      href: '/dashboard/analytics',
      value: ran ? String(current.testsFailed) : null,
      sentence: ran ? changeSentence(find('testsFailed'), days) : quiet,
      chart: {
        kind: 'bars',
        points: trendSeries(trend, 'testsFailed'),
        label: 'Failed tests by day',
      },
    },
    {
      id: 'duration',
      title: 'Average duration',
      Icon: Timer,
      tone: 'text-chart-1',
      href: '/dashboard/analytics',
      value: current.avgDurationMs === null ? null : formatDuration(current.avgDurationMs),
      sentence:
        current.avgDurationMs === null
          ? ran
            ? 'No run reported its duration.'
            : quiet
          : changeSentence(find('avgDurationMs'), days),
      chart: {
        kind: 'line',
        points: trendSeries(trend, 'avgDurationMs'),
        label: 'Average duration by day',
      },
    },
  ];
}
