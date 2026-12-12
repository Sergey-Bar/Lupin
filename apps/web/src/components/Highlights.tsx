import React from 'react';
import { ChevronRight, Sparkline, cn } from '@lupin/ui';
import type { AnalyticsTrend, TrendBucket } from '@lupin/shared-contracts';
import type { Comparison } from '../lib/insights.js';

/** A figure's small picture: a line for a rate, bars for a count, a ring for a score. */
export type HighlightChart =
  | { kind: 'line' | 'bars'; points: readonly number[]; label: string }
  | { kind: 'ring'; value: number; label: string };

export interface Highlight {
  id: string;
  title: string;
  Icon: React.ComponentType<{
    size?: number;
    'aria-hidden'?: boolean | 'true';
    className?: string;
  }>;
  /** A chart text token: the icon, the title and the chart are drawn in it. */
  tone: string;
  href: string;
  /** `null` when there is nothing measured: drawn as a dash, with no chart. */
  value: string | null;
  unit?: string | undefined;
  /** One plain sentence: the change, or why there is no number. */
  sentence: string;
  chart?: HighlightChart | undefined;
}

/** The bucket fields that are a number per day. */
export type DailyKey = {
  [K in keyof TrendBucket]: TrendBucket[K] extends number | null ? K : never;
}[keyof TrendBucket];

/** One trend field day by day, oldest first, leaving out days with no reading. */
export function trendSeries(trend: AnalyticsTrend | null, key: DailyKey): number[] {
  return (trend?.buckets ?? [])
    .map((bucket) => bucket[key])
    .filter((value): value is number => value !== null);
}

/** "Up 4.0% from the previous 14 days." — the change in words, or that there is none to make. */
export function changeSentence(comparison: Comparison | undefined, days: number): string {
  if (comparison === undefined || comparison.delta === null) return 'No earlier window to compare.';
  if (comparison.delta === 0) return `Same as the previous ${String(days)} days.`;
  const direction = comparison.delta > 0 ? 'Up' : 'Down';
  return `${direction} ${comparison.format(Math.abs(comparison.delta))} from the previous ${String(days)} days.`;
}

/**
 * What a card says about one figure of the window: its change when it was measured; else, when
 * runs happened, why there is no number (`unmeasured`); else that there was no run at all.
 */
export function windowSentence(
  measured: boolean,
  ran: boolean,
  unmeasured: string,
  comparison: Comparison | undefined,
  days: number,
): string {
  if (measured) return changeSentence(comparison, days);
  return ran ? unmeasured : `No runs in the last ${String(days)} days.`;
}

/** Bars by day, the latest in full colour and the rest quieter, as the Health app draws them. */
function Bars({ points, label }: { points: readonly number[]; label: string }): React.ReactElement {
  const max = Math.max(...points, 1);
  const width = 112;
  const height = 44;
  const step = width / points.length;
  const bar = Math.max(2, Math.min(10, step * 0.6));
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      className="h-11 w-28"
    >
      {points.map((point, index) => {
        const h = Math.max(2, (point / max) * height);
        return (
          <rect
            key={index}
            x={index * step + (step - bar) / 2}
            y={height - h}
            width={bar}
            height={h}
            rx={bar / 2}
            fill="currentColor"
            opacity={index === points.length - 1 ? 1 : 0.35}
          />
        );
      })}
    </svg>
  );
}

/** A score out of 100 as a closing ring, as the Activity rings are drawn. */
function Ring({ value, label }: { value: number; label: string }): React.ReactElement {
  const share = Math.round(Math.max(0, Math.min(100, value)));
  return (
    <svg
      role="img"
      aria-label={`${label}, ${String(share)} of 100`}
      viewBox="0 0 44 44"
      className="size-12 -rotate-90"
    >
      <circle
        cx="22"
        cy="22"
        r="15.9155"
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        opacity="0.18"
      />
      {/* A round cap on an empty arc still draws a dot; zero is the track alone. */}
      {share === 0 ? null : (
        <circle
          data-arc
          cx="22"
          cy="22"
          r="15.9155"
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${String(share)} 100`}
        />
      )}
    </svg>
  );
}

function Chart({ chart }: { chart: HighlightChart }): React.ReactElement | null {
  if (chart.kind === 'ring') return <Ring value={chart.value} label={chart.label} />;
  if (chart.points.length < 2) return null;
  if (chart.kind === 'bars') return <Bars points={chart.points} label={chart.label} />;
  return (
    <Sparkline
      points={chart.points}
      label={chart.label}
      tone="text-current"
      className="[&_svg]:h-11 [&_svg]:w-28"
    />
  );
}

/**
 * The figures that matter, as the Health app's Highlights: one card each, the name in its own
 * colour, the number large, a small chart of the real series beside it and one sentence under
 * it. A figure with nothing measured says so in words and draws no chart, because an empty
 * chart reads as a measurement of zero. Each card opens the page the figure comes from.
 */
export function Highlights({ items }: { items: readonly Highlight[] }): React.ReactElement {
  return (
    <section
      aria-labelledby="highlights-title"
      data-testid="highlights"
      className="grid shrink-0 gap-3"
    >
      <h2 id="highlights-title" className="text-xl font-semibold tracking-tight text-fg">
        Highlights
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.map(({ id, title, Icon, tone, href, value, unit, sentence, chart }) => (
          <li key={id} data-testid={`highlight-${id}`}>
            <a
              href={href}
              className="group flex h-full flex-col gap-3 rounded-2xl surface-pane px-4 py-3 sm:px-5 sm:py-4 transition-colors duration-100 hover:bg-fg/4 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
            >
              <span className={cn('flex items-center gap-1.5 text-sm font-semibold', tone)}>
                <Icon size={16} aria-hidden="true" />
                <span className="flex-1">{title}</span>
                <ChevronRight
                  size={16}
                  aria-hidden="true"
                  className="text-fg-muted transition-transform duration-100 group-hover:translate-x-0.5 motion-reduce:transition-none"
                />
              </span>
              <span className="flex items-end justify-between gap-3">
                <span className="flex items-baseline gap-1">
                  <span className="font-display text-4xl font-semibold tracking-tight tabular-nums text-fg">
                    {value ?? '—'}
                  </span>
                  {value === null || unit === undefined ? null : (
                    <span className="text-sm font-medium text-fg-muted">{unit}</span>
                  )}
                </span>
                {value === null || chart === undefined ? null : (
                  <span className={cn('shrink-0', tone)}>
                    <Chart chart={chart} />
                  </span>
                )}
              </span>
              <span className="text-sm text-pretty text-fg-muted">{sentence}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
