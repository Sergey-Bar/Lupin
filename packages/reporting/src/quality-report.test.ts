import { describe, expect, it } from 'vitest';
import { QualityReportSchema } from '@lupin/shared-contracts';
import { buildQualityReport } from './quality-report.js';
import { renderQualityReportCsv } from './report-csv.js';
import { renderQualityReportHtml } from './report-html.js';
import { renderQualityReportJson } from './report-json.js';

const empty = buildQualityReport({
  scope: 'project',
  projectId: 'p-1',
  generatedAt: '2026-11-28T08:00:00.000Z',
  endpoint: '/api/v1/projects/p-1',
});

describe('the Quality & Health report model', () => {
  it('marks missing sections as not measured, never as zero', () => {
    expect(QualityReportSchema.safeParse(empty).success).toBe(true);
    expect(empty.metrics.length).toBeGreaterThan(0);
    for (const metric of empty.metrics) {
      expect(metric.measured).toBe(false);
      expect(metric.value).toBeNull();
    }
  });

  it('carries the source, window, unit and observation time on every figure it did read', () => {
    const report = buildQualityReport({
      scope: 'project',
      projectId: 'p-1',
      generatedAt: '2026-11-28T08:00:00.000Z',
      endpoint: '/api/v1/projects/p-1',
      cockpit: {
        status: 'bad',
        score: 42,
        dataAge: 'PT2H',
        window: '7d',
        observedAt: '2026-11-28T06:00:00.000Z',
      },
      pulse: {
        direction: 'down',
        cause: 'unit failures',
        window: '7d',
        observedAt: '2026-11-28T06:00:00.000Z',
      },
      campaign: {
        verdict: 'failed',
        reason: 'unit failed',
        planned: 12,
        failed: 1,
        observedAt: '2026-11-28T07:00:00.000Z',
      },
    });
    const score = report.metrics.find((metric) => metric.metric === 'score');
    expect(score).toMatchObject({
      value: 42,
      measured: true,
      unit: 'score',
      window: '7d',
      source: '/api/v1/projects/p-1',
      observedAt: '2026-11-28T06:00:00.000Z',
    });
    const failed = report.metrics.find((metric) => metric.metric === 'failed_suites');
    expect(failed).toMatchObject({ value: 1, measured: true, unit: 'count' });
    // A value that is genuinely absent inside a measured section is still not measured.
    const tests = buildQualityReport({
      scope: 'project',
      projectId: 'p-1',
      generatedAt: '2026-11-28T08:00:00.000Z',
      endpoint: '/api/v1/projects/p-1',
      testHealth: {
        passRate: null,
        failing: 3,
        flakyShare: null,
        hollow: null,
        gaps: null,
        window: '7d',
        observedAt: null,
      },
    });
    expect(tests.metrics.find((metric) => metric.metric === 'pass_rate')?.measured).toBe(false);
    expect(tests.metrics.find((metric) => metric.metric === 'failing_tests')).toMatchObject({
      value: 3,
      measured: true,
    });

    const graded = buildQualityReport({
      scope: 'install',
      projectId: null,
      generatedAt: '2026-11-28T08:00:00.000Z',
      endpoint: '/api/v1/report',
      health: {
        grade: 'B',
        dimensions: [
          { name: 'security', score: 90 },
          { name: 'tests', score: null },
        ],
        observedAt: null,
      },
      supplyChain: { score: 80, maturity: null, observedAt: null },
      findings: { byBand: { Blocker: 0 }, mockCapabilities: 0, observedAt: null },
    });
    expect(graded.metrics.find((metric) => metric.metric === 'grade')).toMatchObject({
      value: 'B',
      measured: true,
    });
    expect(graded.metrics.find((metric) => metric.metric === 'tests')?.measured).toBe(false);
    expect(graded.metrics.find((metric) => metric.metric === 'open_Blocker')).toMatchObject({
      value: 0,
      measured: true,
      source: 'docs/quality/findings-ledger.json',
    });
    expect(graded.metrics.find((metric) => metric.metric === 'maturity')?.measured).toBe(false);
    expect(graded.metrics.find((metric) => metric.metric === 'supply-chain')).toBeUndefined();
  });
});

describe('the three renderings of the same model', () => {
  it('CSV is RFC 4180, quotes commas, neutralises formulas and leaves a missing value empty', () => {
    const report = buildQualityReport({
      scope: 'project',
      projectId: 'p-1',
      generatedAt: '2026-11-28T08:00:00.000Z',
      endpoint: '/api/v1/projects/p-1',
      campaign: {
        verdict: '=SUM(A1:A2)',
        reason: 'a, "quoted" reason',
        planned: 2,
        failed: 0,
        observedAt: null,
      },
    });
    const csv = renderQualityReportCsv(report);
    expect(csv.startsWith('section,metric,value,unit,window,source,observed_at,measured\r\n')).toBe(
      true,
    );
    // A formula lead is prefixed, and the quote/comma is doubled inside quoted text.
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain('"a, ""quoted"" reason"');
    // A missing figure is an empty cell and says so.
    expect(csv).toMatch(/,false\r\n/u);
  });

  it('HTML escapes text and states "not measured" rather than zero', () => {
    const report = buildQualityReport({
      scope: 'project',
      projectId: 'p-1',
      generatedAt: '2026-11-28T08:00:00.000Z',
      endpoint: '/api/v1/projects/p-1',
    });
    const reportWithFinding = buildQualityReport({
      scope: 'project',
      projectId: 'p-1',
      generatedAt: '2026-11-28T08:00:00.000Z',
      endpoint: '/api/v1/projects/p-1',
      findings: {
        byBand: { Critical: 1 },
        mockCapabilities: 2,
        observedAt: null,
      },
    });
    const html = renderQualityReportHtml(reportWithFinding);
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain('not measured');
    expect(renderQualityReportHtml(report)).toContain('Quality &amp; Health');
    // The band name is escaped, not trusted.
    expect(
      renderQualityReportHtml(
        buildQualityReport({
          scope: 'project',
          projectId: 'p-1',
          generatedAt: '2026-11-28T08:00:00.000Z',
          endpoint: '/x',
          findings: { byBand: { '<Critical>': 1 }, mockCapabilities: 0, observedAt: null },
        }),
      ),
    ).toContain('&lt;Critical&gt;');
  });

  it('JSON is parsed by the contract on the way out', () => {
    const json = renderQualityReportJson(empty);
    expect(QualityReportSchema.safeParse(JSON.parse(json)).success).toBe(true);
  });
});
