import type { QualityReport } from '@lupin/shared-contracts';

/**
 * The report as RFC 4180 CSV, one row per figure.
 *
 * Two rules beyond quoting:
 *
 * - **A spreadsheet formula is neutralised.** A cell beginning `=`, `+`, `-` or `@` is
 *   prefixed with an apostrophe, so a test name or a finding title cannot become a formula
 *   when the file is opened. This is the CSV injection class, and it is cheap to close.
 * - **A missing figure is an empty cell, never `0`.** The `measured` column says which it is,
 *   so a reader cannot mistake an unread metric for a zero.
 */
const HEADER = [
  'section',
  'metric',
  'value',
  'unit',
  'window',
  'source',
  'observed_at',
  'measured',
] as const;

const FORMULA_LEAD = /^[=+\-@\t\r]/u;

function cell(raw: string): string {
  let value = raw;
  if (FORMULA_LEAD.test(value)) value = `'${value}`;
  if (/[",\r\n]/u.test(value)) value = `"${value.replace(/"/gu, '""')}"`;
  return value;
}

export function renderQualityReportCsv(report: QualityReport): string {
  const lines = [HEADER.join(',')];
  for (const metric of report.metrics) {
    lines.push(
      [
        metric.section,
        metric.metric,
        metric.value === null ? '' : String(metric.value),
        metric.unit,
        metric.window,
        metric.source,
        metric.observedAt ?? '',
        metric.measured ? 'true' : 'false',
      ]
        .map((value) => cell(value))
        .join(','),
    );
  }
  // CRLF: RFC 4180's line break, and what Excel expects.
  return `${lines.join('\r\n')}\r\n`;
}
