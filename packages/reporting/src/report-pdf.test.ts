import { describe, expect, it } from 'vitest';
import { buildQualityReport } from './quality-report.js';
import { escapePdfText, renderQualityReportPdf, wrapLine } from './report-pdf.js';

const report = buildQualityReport({
  scope: 'project',
  projectId: 'p-1',
  generatedAt: '2026-12-19T08:00:00.000Z',
  endpoint: '/api/v1/projects/p-1/report',
  findings: { byBand: { Critical: 1 }, mockCapabilities: 0, observedAt: null },
});

describe('the Quality & Health report PDF', () => {
  it('is a self-contained PDF that names its metric text and is deterministic', () => {
    const first = Buffer.from(renderQualityReportPdf(report)).toString('latin1');
    const second = Buffer.from(renderQualityReportPdf(report)).toString('latin1');
    expect(first.startsWith('%PDF-1.4\n')).toBe(true);
    expect(first.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(first).toBe(second);
    expect(first).toContain('Quality & Health report - p-1');
    expect(first).toContain('FINDINGS');
    expect(first).toContain('open_Critical: 1');
    expect(first).toContain('not measured');
    expect(first).toContain('/Count 1');
    expect(first).toMatch(/startxref\n\d+\n%%EOF/u);
  });

  it('escapes PDF string delimiters and replaces non-ASCII text', () => {
    expect(escapePdfText('a (b) \\ c')).toBe('a \\(b\\) \\\\ c');
    expect(escapePdfText('caf\u00E9')).toBe('caf?');
  });

  it('paginates a long report rather than overflowing one page', () => {
    const metrics = Array.from({ length: 80 }, (_, index) => ({
      section: 'tests' as const,
      metric: `metric_${String(index)}`,
      value: index,
      unit: 'count',
      window: '7d',
      source: 'endpoint',
      observedAt: null,
      measured: true,
    }));
    const long = { ...report, metrics };
    const text = Buffer.from(renderQualityReportPdf(long)).toString('latin1');
    expect(text).toContain('/Count 2');
    expect(text).toContain('metric_79');
  });

  it('wraps long lines by word and hard-splits a word longer than the width', () => {
    expect(wrapLine('one two three', 30)).toEqual(['one two three']);
    expect(wrapLine('one two three four', 10)).toEqual(['one two', 'three four']);
    expect(wrapLine('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });
});
