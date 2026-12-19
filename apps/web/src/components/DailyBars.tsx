import React from 'react';
import { cn } from '@lupin/ui';
import { shortDate } from '../lib/insights.js';

/**
 * One count per day, as bars scaled to the busiest day.
 *
 * HTML bars rather than SVG: a column of `div`s scales with the panel and keeps its text
 * crisp, and there is no second axis to align. The shape is said once in words for a screen
 * reader, and every number is in a visually hidden table beneath. A window with none says so
 * instead of drawing an empty strip that reads as "no data".
 */
const sumValues = (days: readonly { value: number }[]): number =>
  days.reduce((total, day) => total + day.value, 0);

const peakDay = (
  days: readonly { date: string; value: number }[],
): { date: string; value: number } =>
  days.reduce((best, day) => (day.value > best.value ? day : best));

const changeTone = (change: number): string =>
  change > 0 ? 'text-danger' : change < 0 ? 'text-success' : 'text-fg-muted';

const changeSign = (change: number): string => (change > 0 ? '+' : change < 0 ? '−' : '±');

function Bar({
  day,
  peak,
}: {
  day: { date: string; value: number };
  peak: { date: string; value: number };
}): React.ReactElement {
  const height = `${String(Math.round((day.value / peak.value) * 100))}%`;
  return (
    <div className="relative flex h-full flex-1 flex-col justify-end">
      {day === peak ? (
        <span
          data-testid="daily-peak"
          aria-hidden="true"
          className="absolute inset-x-0 mb-1 text-center text-xs font-medium tabular-nums text-fg"
          style={{ bottom: height }}
        >
          {String(day.value)}
        </span>
      ) : null}
      {day.value === 0 ? (
        // A day with none still has its place: a stub on the baseline, not a gap.
        <div
          data-testid="daily-bar"
          data-empty="true"
          title={`${shortDate(day.date)}: 0`}
          className="h-0.5 rounded-full bg-border-strong"
        />
      ) : (
        <div
          data-testid="daily-bar"
          title={`${shortDate(day.date)}: ${String(day.value)}`}
          className="min-h-0.5 rounded-t-md bg-chart-bar"
          style={{ height }}
        />
      )}
    </div>
  );
}

function Comparison({
  half,
  recent,
  before,
  change,
}: {
  half: number;
  recent: number;
  before: number;
  change: number;
}): React.ReactElement | null {
  if (half === 0) return null;
  return (
    <p data-testid="daily-compare" className="text-xs text-fg-muted">
      {String(recent)} in the last {String(half)} days, vs {String(before)} in the {String(half)}{' '}
      before{' '}
      <span className={cn('font-medium', changeTone(change))}>
        {changeSign(change)}
        {String(Math.abs(change))}
      </span>
    </p>
  );
}

export function DailyBars({
  days,
  label,
  tone,
}: {
  days: readonly { date: string; value: number }[];
  label: string;
  /** A chart token text class, e.g. `text-chart-flaky`; the bars draw in `currentColor`. */
  tone: string;
}): React.ReactElement {
  const total = sumValues(days);
  if (total === 0) return <p className="text-sm text-fg-muted">None in this window.</p>;
  const peak = peakDay(days);
  const summary = `${label}: ${String(total)} over ${String(days.length)} days, most on ${shortDate(peak.date)} (${String(peak.value)}).`;
  // No chart without a comparison: the recent half of the window against the half before it.
  // A count of failures, so more is worse.
  const half = Math.floor(days.length / 2);
  const recent = sumValues(days.slice(days.length - half));
  const before = sumValues(days.slice(days.length - 2 * half, days.length - half));
  const change = recent - before;
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div role="img" aria-label={summary} className={cn('flex h-28 items-end gap-1 pt-5', tone)}>
        {days.map((day) => (
          <Bar key={day.date} day={day} peak={peak} />
        ))}
      </div>
      <figcaption
        aria-hidden="true"
        className="flex justify-between text-xs tabular-nums text-fg-muted"
      >
        <span>{shortDate(days[0]?.date ?? peak.date)}</span>
        <span>
          {String(total)} total · peak {String(peak.value)}
        </span>
        <span>{shortDate(days.at(-1)?.date ?? peak.date)}</span>
      </figcaption>
      <Comparison half={half} recent={recent} before={before} change={change} />
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Count</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.date}>
                <th scope="row">{day.date}</th>
                <td>{day.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
