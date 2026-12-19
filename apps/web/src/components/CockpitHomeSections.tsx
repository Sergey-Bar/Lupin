import React from 'react';
import { Skeleton, StatusDot } from '@lupin/ui';

import { NowHero } from './HomeHero.js';
import { AttentionSection, type NowSources } from './Now.js';
import { useResource } from '../hooks/useResource.js';
import { lazyPage } from './lazy-page.js';
import { DailyBars } from './DailyBars.js';
import { Panel } from './kit.js';
import { ReadFailed } from './ReadFailed.js';
import type { CockpitSources } from './Cockpit.js';

export type HomeView = 'triage' | 'release';

const BriefingCard = lazyPage(() => import('./Briefing.js'), 'BriefingCard');
const FailureClustersPanel = lazyPage(() => import('./InsightsCauses.js'), 'FailureClustersPanel');

export function HomeHero({
  load,
  projectId,
  navigate,
}: {
  load: CockpitSources['readiness'];
  projectId: string | undefined;
  navigate: (to: string) => void;
}): React.ReactElement | null {
  if (load === undefined) return null;
  return <NowHero load={load} projectId={projectId} navigate={navigate} />;
}

export function HomeTriage({
  view,
  attention,
  clusters,
  projectId,
  navigate,
  now,
  underVerdict,
}: {
  view: HomeView;
  attention: NowSources;
  clusters: CockpitSources['clusters'];
  projectId: string | undefined;
  navigate: (to: string) => void;
  now?: (() => Date) | undefined;
  underVerdict: boolean;
}): React.ReactElement | null {
  if (view !== 'triage') return null;
  return (
    <>
      <AttentionSection
        sources={attention}
        navigate={navigate}
        underVerdict={underVerdict}
        {...(now === undefined ? {} : { now })}
      />
      {clusters === undefined ? null : (
        <TriageCauses key={`causes-${projectId ?? ''}`} load={clusters} projectId={projectId} />
      )}
    </>
  );
}

export function HomeRelease({
  view,
  readiness,
  briefing,
  trend,
  projectId,
}: {
  view: HomeView;
  readiness: CockpitSources['readiness'];
  briefing: CockpitSources['briefing'];
  trend: CockpitSources['trend'];
  projectId: string | undefined;
}): React.ReactElement | null {
  if (view !== 'release') return null;
  return (
    <>
      {readiness === undefined ? null : (
        <ReleaseReasons key={`reasons-${projectId ?? ''}`} load={readiness} projectId={projectId} />
      )}
      {briefing === undefined ? null : (
        <HomeBriefing key={`briefing-${projectId ?? ''}`} load={briefing} projectId={projectId} />
      )}
      {trend === undefined ? null : (
        <ReleaseTrend key={`trend-${projectId ?? ''}`} load={trend} projectId={projectId} />
      )}
    </>
  );
}

/**
 * Release: what happened over the last week, so a lead coming back reads it before deciding.
 * Read on its own, so a slow briefing never holds the verdict back.
 */
function HomeBriefing({
  load,
  projectId,
}: {
  load: NonNullable<CockpitSources['briefing']>;
  projectId: string | undefined;
}): React.ReactElement {
  const read = useResource(() => load(projectId), [load, projectId]);
  return <BriefingCard read={read} projectId={projectId} />;
}

/**
 * Release: is the risk rising or falling? Failed results per day over the window, with the
 * recent half against the half before it, so a lead sees the direction and not only today.
 */
function ReleaseTrend({
  load,
  projectId,
}: {
  load: NonNullable<CockpitSources['trend']>;
  projectId: string | undefined;
}): React.ReactElement {
  const days = useResource(() => load(projectId), [load, projectId]);
  if (days.status === 'loading') return <Skeleton className="h-32 w-full" />;
  if (days.status === 'error') return <ReadFailed failure={days} />;
  return (
    <Panel title="Failed results per day, every project" data-testid="release-trend">
      <DailyBars
        days={days.value.map((day) => ({ date: day.date, value: day.failed }))}
        label="Failed results per day"
        tone="text-chart-fail"
      />
    </Panel>
  );
}

/**
 * Release: every reason behind the decision, worst first, so a lead reads the whole case for
 * go or no-go on one screen. Passing gates are left out; the band already says what holds.
 */
function ReleaseReasons({
  load,
  projectId,
}: {
  load: NonNullable<CockpitSources['readiness']>;
  projectId: string | undefined;
}): React.ReactElement {
  const card = useResource(() => load(projectId), [load, projectId]);
  if (card.status === 'loading') return <Skeleton className="h-32 w-full" />;
  if (card.status === 'error') return <ReadFailed failure={card} />;
  const RANK: Record<string, number> = { 'no-go': 0, caution: 1, unknown: 2 };
  const reasons = card.value.reasons
    .filter((reason) => reason.level !== 'go')
    .sort((a, b) => (RANK[a.level] ?? 3) - (RANK[b.level] ?? 3));
  return (
    <Panel title="Why this decision">
      {reasons.length === 0 ? (
        <p className="text-sm text-fg-muted">Every release gate passes.</p>
      ) : (
        <ul aria-label="Why this decision" className="flex flex-col gap-2">
          {reasons.map((reason) => (
            <li key={reason.code} className="flex items-center gap-3 text-sm text-fg">
              <StatusDot
                status={
                  reason.level === 'no-go' ? 'bad' : reason.level === 'caution' ? 'warn' : 'unknown'
                }
              />
              {reason.message}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Failures grouped by root cause, Sentry-style: one row per cause, biggest first. */
function TriageCauses({
  load,
  projectId,
}: {
  load: NonNullable<CockpitSources['clusters']>;
  projectId: string | undefined;
}): React.ReactElement {
  const clusters = useResource(() => load(projectId), [load, projectId]);
  if (clusters.status === 'loading') return <Skeleton className="h-40 w-full" />;
  if (clusters.status === 'error') return <ReadFailed failure={clusters} />;
  return <FailureClustersPanel clusters={clusters.value} className="" />;
}
