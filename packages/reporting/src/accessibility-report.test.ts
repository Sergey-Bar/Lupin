import { describe, expect, it } from 'vitest';
import type { AccessibilitySummary } from '@lupin/shared-contracts';
import {
  buildAccessibilityReport,
  mappingFor,
  renderAccessibilityReportHtml,
} from './accessibility-report.js';

const summary = (overrides: Partial<AccessibilitySummary> = {}): AccessibilitySummary => ({
  branch: 'main',
  totals: { critical: 2, high: 0, medium: 1, low: 0, info: 0 },
  rows: [
    {
      ruleId: 'image-alt',
      severity: 'critical',
      path: 'https://example.test/form.html',
      open: 2,
      accepted: 0,
      suppressed: 0,
    },
    {
      ruleId: 'color-contrast',
      severity: 'medium',
      path: 'https://example.test/form.html',
      open: 1,
      accepted: 0,
      suppressed: 0,
    },
  ],
  ...overrides,
});

describe('the WCAG 2.2 AA accessibility report', () => {
  it('maps known axe rules to criteria and keeps unknown rules unmapped', () => {
    expect(mappingFor('image-alt')).toEqual({
      criterion: '1.1.1',
      title: 'Non-text Content',
      level: 'A',
    });
    expect(mappingFor('color-contrast')).toMatchObject({ criterion: '1.4.3', level: 'AA' });
    expect(mappingFor('some-new-rule')).toEqual({
      criterion: 'unmapped',
      title: 'Rule without a WCAG 2.2 mapping',
      level: 'unmapped',
    });
  });

  it('builds criteria totals and is nonconformant when findings are open', () => {
    const report = buildAccessibilityReport({
      projectId: 'p-1',
      generatedAt: '2026-12-19T08:00:00.000Z',
      summary: summary(),
    });
    expect(report.verdict).toBe('nonconformant');
    expect(report.criteria.find((item) => item.criterion === '1.1.1')).toMatchObject({
      level: 'A',
      open: 2,
      rules: ['image-alt'],
    });
    expect(report.rows.find((row) => row.ruleId === 'color-contrast')?.criterion).toBe('1.4.3');
    expect(report.unmappedRules).toEqual([]);
  });

  it('lists an unmapped rule instead of hiding it', () => {
    const report = buildAccessibilityReport({
      projectId: 'p-1',
      generatedAt: '2026-12-19T08:00:00.000Z',
      summary: summary({
        rows: [
          {
            ruleId: 'brand-new-rule',
            severity: 'high',
            path: null,
            open: 1,
            accepted: 0,
            suppressed: 0,
          },
        ],
      }),
    });
    expect(report.unmappedRules).toEqual(['brand-new-rule']);
    expect(report.verdict).toBe('nonconformant');
  });

  it('is not measured when no row exists and nonconformant when findings are only accepted', () => {
    const empty = buildAccessibilityReport({
      projectId: 'p-1',
      generatedAt: '2026-12-19T08:00:00.000Z',
      summary: summary({ rows: [], totals: { critical: 0, high: 0, medium: 0, low: 0, info: 0 } }),
    });
    expect(empty.verdict).toBe('not_measured');
    expect(renderAccessibilityReportHtml(empty)).toContain('conformance is not measured');

    const accepted = buildAccessibilityReport({
      projectId: 'p-1',
      generatedAt: '2026-12-19T08:00:00.000Z',
      summary: summary({
        rows: [
          {
            ruleId: 'image-alt',
            severity: 'critical',
            path: null,
            open: 0,
            accepted: 1,
            suppressed: 0,
          },
        ],
      }),
    });
    expect(accepted.verdict).toBe('nonconformant');
  });

  it('is conformant only when there are measured rows and nothing in a triage state', () => {
    const report = buildAccessibilityReport({
      projectId: 'p-1',
      generatedAt: '2026-12-19T08:00:00.000Z',
      summary: summary({
        rows: [
          {
            ruleId: 'image-alt',
            severity: 'critical',
            path: null,
            open: 0,
            accepted: 0,
            suppressed: 0,
          },
        ],
        totals: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
      }),
    });
    expect(report.verdict).toBe('conformant');
  });

  it('renders a deterministic CSP-locked HTML page and escapes finding text', () => {
    const report = buildAccessibilityReport({
      projectId: 'p-1',
      generatedAt: '2026-12-19T08:00:00.000Z',
      summary: summary({
        rows: [
          {
            ruleId: 'image-alt',
            severity: 'critical',
            path: 'https://example.test/<script>',
            open: 1,
            accepted: 0,
            suppressed: 0,
          },
        ],
      }),
    });
    const first = renderAccessibilityReportHtml(report);
    const second = renderAccessibilityReportHtml(report);
    expect(first).toBe(second);
    expect(first).toContain("default-src 'none'");
    expect(first).toContain('Verdict: nonconformant');
    expect(first).toContain('https://example.test/&lt;script&gt;');
    expect(first).not.toContain('<script>');
  });
});
