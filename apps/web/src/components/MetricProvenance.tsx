import React from 'react';
import type { CockpitMetric, CockpitMetricId, CockpitWindow } from '@lupin/shared-contracts';
import { ago } from '../lib/health-view.js';

/**
 * Where one cockpit number came from, when it was read, and over what window (task 2.5).
 *
 * The mapping is by metric id because the id is the contract's name for the number; a second
 * copy in the service would be a second authority. A missing value is already rendered as an
 * em dash and explained by the status line above this one; this line never prints a zero for
 * it, because the freshness and the source are still true when the value is unknown.
 */
const SOURCE: Record<CockpitMetricId, string> = {
  security: 'repository health and the supply chain',
  tests: 'run results',
  'code-quality': 'repository health',
  dependencies: 'the supply chain',
  coverage: 'coverage reports',
  'flaky-tests': 'flake cost',
  'run-pass-rate': 'run results',
};

const WINDOW: Record<CockpitWindow, string> = {
  '7d': 'last 7 days',
  release: 'since the last release',
};

export function MetricProvenance({
  metric,
  window,
  generatedAt,
}: {
  metric: CockpitMetric;
  window: CockpitWindow;
  generatedAt: string;
}): React.ReactElement {
  return (
    <p data-testid={`cockpit-metric-provenance-${metric.id}`} className="text-xs text-fg-muted">
      {SOURCE[metric.id]} · {WINDOW[window]} · read {ago(metric.series.at(-1)?.at ?? generatedAt)}
    </p>
  );
}
