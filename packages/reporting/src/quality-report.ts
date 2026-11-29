import type {
  QualityReport,
  QualityReportMetric,
  QualityReportSection,
} from '@lupin/shared-contracts';

/**
 * Build the Quality & Health report from the owners of the numbers.
 *
 * Nothing here computes a score, a rate or a grade. It reads what the cockpit, the pulse, the
 * health reader, the campaign reader and the findings register already decided, and gives each
 * figure its section, unit, window, source and observation time. A section whose input is
 * missing produces one `measured: false` row instead of a zero, because a zero is a reading
 * and "nobody measured this" is not.
 */
export interface QualityReportInput {
  readonly scope: 'project' | 'install';
  readonly projectId: string | null;
  readonly generatedAt: string;
  /** The endpoint every project-scoped figure came from, for `source`. */
  readonly endpoint: string;
  readonly cockpit?: {
    readonly status: string;
    readonly score: number | null;
    readonly dataAge: string | null;
    readonly window: string;
    readonly observedAt: string | null;
  } | null;
  readonly pulse?: {
    readonly direction: string;
    readonly cause: string | null;
    readonly window: string;
    readonly observedAt: string | null;
  } | null;
  readonly health?: {
    readonly grade: string | null;
    readonly dimensions: ReadonlyArray<{ readonly name: string; readonly score: number | null }>;
    readonly observedAt: string | null;
  } | null;
  readonly testHealth?: {
    readonly passRate: number | null;
    readonly failing: number | null;
    readonly flakyShare: number | null;
    readonly hollow: number | null;
    readonly gaps: number | null;
    readonly window: string;
    readonly observedAt: string | null;
  } | null;
  readonly campaign?: {
    readonly verdict: string;
    readonly reason: string | null;
    readonly planned: number;
    readonly failed: number;
    readonly observedAt: string | null;
  } | null;
  readonly findings?: {
    readonly byBand: Readonly<Record<string, number>>;
    readonly mockCapabilities: number;
    readonly observedAt: string | null;
  } | null;
  readonly supplyChain?: {
    readonly score: number | null;
    readonly maturity: number | null;
    readonly observedAt: string | null;
  } | null;
}

function row(
  section: QualityReportSection,
  metric: string,
  value: number | string | null,
  input: {
    unit?: string;
    window?: string;
    source: string;
    observedAt?: string | null;
  },
): QualityReportMetric {
  return {
    section,
    metric,
    value,
    unit: input.unit ?? '',
    window: input.window ?? 'latest',
    source: input.source,
    observedAt: input.observedAt ?? null,
    measured: value !== null,
  };
}

function notMeasured(section: QualityReportSection, source: string): QualityReportMetric {
  return row(section, 'measured', null, { source, window: 'latest' });
}

function verdictRows(input: QualityReportInput, source: string): QualityReportMetric[] {
  const cockpit = input.cockpit;
  if (cockpit === undefined || cockpit === null) return [notMeasured('verdict', source)];
  return [
    row('verdict', 'verdict', cockpit.status, {
      window: cockpit.window,
      source,
      observedAt: cockpit.observedAt,
    }),
    row('verdict', 'score', cockpit.score, {
      unit: 'score',
      window: cockpit.window,
      source,
      observedAt: cockpit.observedAt,
    }),
    row('verdict', 'data_age', cockpit.dataAge, {
      unit: 'duration',
      window: cockpit.window,
      source,
      observedAt: cockpit.observedAt,
    }),
  ];
}

function pulseRows(input: QualityReportInput, source: string): QualityReportMetric[] {
  const pulse = input.pulse;
  if (pulse === undefined || pulse === null) return [notMeasured('pulse', source)];
  return [
    row('pulse', 'direction', pulse.direction, {
      window: pulse.window,
      source,
      observedAt: pulse.observedAt,
    }),
    row('pulse', 'cause', pulse.cause, {
      window: pulse.window,
      source,
      observedAt: pulse.observedAt,
    }),
  ];
}

function healthRows(input: QualityReportInput, source: string): QualityReportMetric[] {
  const health = input.health;
  if (health === undefined || health === null) return [notMeasured('health', source)];
  const grade = row('health', 'grade', health.grade, { source, observedAt: health.observedAt });
  return [
    grade,
    ...health.dimensions.map((dimension) =>
      row('health', dimension.name, dimension.score, {
        unit: 'score',
        source,
        observedAt: health.observedAt,
      }),
    ),
  ];
}

function testRows(input: QualityReportInput, source: string): QualityReportMetric[] {
  const tests = input.testHealth;
  if (tests === undefined || tests === null) return [notMeasured('tests', source)];
  const base = { window: tests.window, source, observedAt: tests.observedAt };
  return [
    row('tests', 'pass_rate', tests.passRate, { ...base, unit: 'percent' }),
    row('tests', 'failing_tests', tests.failing, { ...base, unit: 'count' }),
    row('tests', 'flaky_share', tests.flakyShare, { ...base, unit: 'percent' }),
    row('tests', 'hollow_tests', tests.hollow, { ...base, unit: 'count' }),
    row('tests', 'automation_gaps', tests.gaps, { ...base, unit: 'count' }),
  ];
}

function campaignRows(input: QualityReportInput, source: string): QualityReportMetric[] {
  const campaign = input.campaign;
  if (campaign === undefined || campaign === null) return [notMeasured('campaign', source)];
  const base = { source, observedAt: campaign.observedAt };
  return [
    row('campaign', 'verdict', campaign.verdict, base),
    row('campaign', 'reason', campaign.reason, base),
    row('campaign', 'planned_suites', campaign.planned, { ...base, unit: 'count' }),
    row('campaign', 'failed_suites', campaign.failed, { ...base, unit: 'count' }),
  ];
}

function findingsRows(input: QualityReportInput, source: string): QualityReportMetric[] {
  const findings = input.findings;
  if (findings === undefined || findings === null) return [notMeasured('findings', source)];
  const bands = Object.entries(findings.byBand)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([band, count]) =>
      row('findings', `open_${band}`, count, {
        unit: 'count',
        source: 'docs/quality/findings-ledger.json',
        observedAt: findings.observedAt,
      }),
    );
  return [
    ...bands,
    row('findings', 'mock_capabilities', findings.mockCapabilities, {
      unit: 'count',
      source: 'docs/migration/capability-register.md',
      observedAt: findings.observedAt,
    }),
  ];
}

function supplyChainRows(input: QualityReportInput, source: string): QualityReportMetric[] {
  const chain = input.supplyChain;
  if (chain === undefined || chain === null) return [notMeasured('supply-chain', source)];
  return [
    row('supply-chain', 'score', chain.score, {
      unit: 'score',
      source,
      observedAt: chain.observedAt,
    }),
    row('supply-chain', 'maturity', chain.maturity, {
      unit: 'percent',
      source,
      observedAt: chain.observedAt,
    }),
  ];
}

export function buildQualityReport(input: QualityReportInput): QualityReport {
  const source = input.endpoint;
  return {
    schemaVersion: '1',
    scope: input.scope,
    projectId: input.projectId,
    generatedAt: input.generatedAt,
    metrics: [
      ...verdictRows(input, source),
      ...pulseRows(input, source),
      ...healthRows(input, source),
      ...testRows(input, source),
      ...campaignRows(input, source),
      ...findingsRows(input, source),
      ...supplyChainRows(input, source),
    ],
  };
}
