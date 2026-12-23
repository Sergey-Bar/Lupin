import React from 'react';
import { Skeleton, Sparkline, StatusDot, type DotStatus } from '@lupin/ui';
import type {
  QualityDimensionView,
  QualityIndex,
  QualityIndexHistory,
} from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';

/**
 * The Quality Index on Home (QA OS W2): one composite, six dimensions, three drivers and the
 * one action with the largest expected gain.
 *
 * A dimension the install could not measure is drawn with the word `unknown` and a muted dot,
 * never a zero and never a green one: the grey dot is what tells a reader "not measured"
 * apart from "measured and poor". The rows open the dimension page, which lists the readings
 * — value, unit, source and window — the composite was computed from.
 */
export type QualityIndexSource = (projectId: string | undefined) => Promise<QualityIndex | null>;

/** The daily composites the small trend is drawn from; `null` when there is no project. */
export type QualityIndexTrendSource = (
  projectId: string | undefined,
) => Promise<QualityIndexHistory | null>;

const TONE = (score: number | null): DotStatus => {
  if (score === null) return 'unknown';
  if (score >= 80) return 'good';
  if (score >= 60) return 'info';
  return 'bad';
};

const shown = (score: number | null, digits = 1): string =>
  score === null ? 'unknown' : score.toFixed(digits);

const signed = (value: number): string => `${value > 0 ? '+' : ''}${value.toFixed(1)}`;

export function HomeQualityIndex({
  source,
  trend,
  projectId,
  navigate,
}: {
  source: QualityIndexSource | undefined;
  trend?: QualityIndexTrendSource;
  projectId: string | undefined;
  navigate?: (to: string) => void;
}): React.ReactElement | null {
  return source === undefined ? null : (
    <QualityIndexPanel load={source} trend={trend} projectId={projectId} navigate={navigate} />
  );
}

export function QualityIndexPanel({
  load,
  trend: trendSource,
  projectId,
  navigate,
}: {
  load: QualityIndexSource;
  trend?: QualityIndexTrendSource;
  projectId: string | undefined;
  navigate?: (to: string) => void;
}): React.ReactElement | null {
  const index = useResource(() => load(projectId), [load, projectId]);
  const trend = useResource(
    () => (trendSource === undefined ? Promise.resolve(null) : trendSource(projectId)),
    [trendSource, projectId],
  );
  if (index.status === 'loading') {
    return <Skeleton data-testid="quality-index-loading" className="h-56 w-full" />;
  }
  if (index.status === 'error') {
    return (
      <p data-testid="quality-index-unread" role="status" className="text-sm text-fg-muted">
        Lupin could not read the quality index ({index.message}).
      </p>
    );
  }
  const value = index.value;
  if (value === null) return null;
  const history = trend.status === 'ready' ? trend.value : null;
  return <QualityIndexContent value={value} history={history} navigate={navigate} />;
}

function trendPoints(history: QualityIndexHistory | null): number[] {
  return (history?.points ?? [])
    .map((point) => point.composite)
    .filter((composite): composite is number => composite !== null);
}

function trendDirection(points: readonly number[]): 'up' | 'down' | 'flat' | undefined {
  const first = points[0];
  const last = points.at(-1);
  if (points.length < 2 || first === undefined || last === undefined) return undefined;
  if (last > first) return 'up';
  if (last < first) return 'down';
  return 'flat';
}

function QualityIndexContent({
  value,
  history,
  navigate,
}: {
  value: QualityIndex;
  history: QualityIndexHistory | null;
  navigate: ((to: string) => void) | undefined;
}): React.ReactElement {
  const points = trendPoints(history);
  const direction = trendDirection(points);
  return (
    <section
      aria-label="Quality index"
      data-testid="quality-index"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <QualityIndexHeader value={value} />
      <QualityTrend value={value} points={points} direction={direction} />
      <QualityDimensions value={value} navigate={navigate} />
      <QualityDrivers value={value} />
      <QualityNextAction value={value} />
      <QualityUnavailable value={value} />
    </section>
  );
}

function QualityIndexHeader({ value }: { value: QualityIndex }): React.ReactElement {
  return (
    <header className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-base font-semibold">Quality index</h2>
      <p className="text-sm text-fg-muted">
        {shown(value.composite)} / 100
        {value.delta === null ? null : ` (${signed(value.delta)} this window)`} |{' '}
        {Math.round(value.confidence * 100)}% confidence
      </p>
    </header>
  );
}

function QualityTrend({
  value,
  points,
  direction,
}: {
  value: QualityIndex;
  points: readonly number[];
  direction: 'up' | 'down' | 'flat' | undefined;
}): React.ReactElement | null {
  if (points.length === 0) return null;
  return (
    <div data-testid="quality-trend" className="flex items-center gap-3">
      <Sparkline
        points={points}
        label="Quality index over the last days"
        value={`${shown(value.composite)} today`}
        {...(direction === undefined ? {} : { trend: direction })}
      />
      <span className="text-sm text-fg-muted">
        {points.length} day{points.length === 1 ? '' : 's'} of history
      </span>
    </div>
  );
}

function QualityDimensions({
  value,
  navigate,
}: {
  value: QualityIndex;
  navigate: ((to: string) => void) | undefined;
}): React.ReactElement {
  return (
    <ul data-testid="quality-dimensions" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {value.dimensions.map((dimension) => (
        <li key={dimension.dimension}>
          <DimensionRow dimension={dimension} navigate={navigate} />
        </li>
      ))}
    </ul>
  );
}

function QualityDrivers({ value }: { value: QualityIndex }): React.ReactElement | null {
  if (value.drivers.length === 0) return null;
  return (
    <div data-testid="quality-drivers" className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold">What moved it</h3>
      <ul className="flex flex-col gap-1 text-sm text-fg-muted">
        {value.drivers.map((driver) => (
          <li key={`${driver.dimension}:${driver.key}`}>
            {signed(driver.contribution)} points | {driver.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function QualityNextAction({ value }: { value: QualityIndex }): React.ReactElement {
  return (
    <p data-testid="quality-next" className="text-sm">
      {value.suggestedAction === null
        ? 'No action has a measurable expected gain: every reading is at its target.'
        : `${value.suggestedAction.action} (+${value.suggestedAction.contribution.toFixed(
            1,
          )} expected on the index).`}
    </p>
  );
}

function QualityUnavailable({ value }: { value: QualityIndex }): React.ReactElement | null {
  if (value.unavailable.length === 0) return null;
  return (
    <p data-testid="quality-unavailable" className="text-sm text-fg-muted">
      Not measured on this install: {value.unavailable.join(', ')}.
    </p>
  );
}

function DimensionRow({
  dimension,
  navigate,
}: {
  dimension: QualityDimensionView;
  navigate?: (to: string) => void;
}): React.ReactElement {
  const body = (
    <>
      <span className="flex items-center gap-2 text-sm">
        <StatusDot status={TONE(dimension.score)} />
        <span>{dimension.label}</span>
      </span>
      <span className="font-display text-sm tabular-nums">
        {dimension.score === null ? 'unknown' : dimension.score.toFixed(1)}
      </span>
    </>
  );
  const classes =
    'flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface p-2 text-start';
  return navigate === undefined ? (
    <div data-testid={`quality-dimension-${dimension.dimension}`} className={classes}>
      {body}
    </div>
  ) : (
    <button
      type="button"
      data-testid={`quality-dimension-${dimension.dimension}`}
      aria-label={`${dimension.label}: ${
        dimension.score === null ? 'unknown' : dimension.score.toFixed(1)
      }. Open its readings.`}
      className={`${classes} hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus`}
      onClick={() => navigate(`/dashboard/quality/${dimension.dimension}`)}
    >
      {body}
    </button>
  );
}
