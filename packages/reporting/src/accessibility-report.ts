import type {
  AccessibilityCriterion,
  AccessibilityReport,
  AccessibilityReportRow,
  AccessibilitySummary,
} from '@lupin/shared-contracts';

/**
 * The WCAG 2.2 AA evidence report, built from the accessibility findings the grade already reads.
 *
 * ## What maps to what
 *
 * axe-core reports rule ids, not success criteria. The table below is the mapping for the rules
 * this product ingests; a rule with no mapping is kept under `unmapped` rather than dropped,
 * because an open finding whose criterion nobody named is still an open finding. Levels are the
 * WCAG 2.2 level of the criterion, and an unmapped rule has level `unmapped` — never `A` by
 * default, which would claim more than the table knows.
 *
 * ## The verdict is strict
 *
 * `conformant` requires a measured run and zero findings in every triage state: fixed is the
 * only state the report treats as closed. An accepted or suppressed finding is a decision to
 * ship a known barrier, so it cannot sit beside a conformance claim. `not_measured` is a run
 * with no rows at all; anything else is `nonconformant`.
 */
interface WcagMapping {
  criterion: string;
  title: string;
  level: 'A' | 'AA' | 'AAA';
}

const WCAG_RULES: Readonly<Record<string, WcagMapping>> = {
  'image-alt': { criterion: '1.1.1', title: 'Non-text Content', level: 'A' },
  'input-image-alt': { criterion: '1.1.1', title: 'Non-text Content', level: 'A' },
  'area-alt': { criterion: '1.1.1', title: 'Non-text Content', level: 'A' },
  'object-alt': { criterion: '1.1.1', title: 'Non-text Content', level: 'A' },
  'svg-img-alt': { criterion: '1.1.1', title: 'Non-text Content', level: 'A' },
  'video-caption': { criterion: '1.2.2', title: 'Captions (Prerecorded)', level: 'A' },
  'heading-order': { criterion: '1.3.1', title: 'Info and Relationships', level: 'A' },
  list: { criterion: '1.3.1', title: 'Info and Relationships', level: 'A' },
  'color-contrast': { criterion: '1.4.3', title: 'Contrast (Minimum)', level: 'AA' },
  'meta-viewport': { criterion: '1.4.4', title: 'Resize Text', level: 'AA' },
  bypass: { criterion: '2.4.1', title: 'Bypass Blocks', level: 'A' },
  'document-title': { criterion: '2.4.2', title: 'Page Titled', level: 'A' },
  'focus-order-semantics': { criterion: '2.4.3', title: 'Focus Order', level: 'A' },
  'link-name': { criterion: '2.4.4', title: 'Link Purpose (In Context)', level: 'A' },
  'target-size': { criterion: '2.5.8', title: 'Target Size (Minimum)', level: 'AA' },
  'html-has-lang': { criterion: '3.1.1', title: 'Language of Page', level: 'A' },
  'html-lang-valid': { criterion: '3.1.1', title: 'Language of Page', level: 'A' },
  'html-xml-lang-mismatch': { criterion: '3.1.1', title: 'Language of Page', level: 'A' },
  'valid-lang': { criterion: '3.1.2', title: 'Language of Parts', level: 'AA' },
  label: { criterion: '3.3.2', title: 'Labels or Instructions', level: 'A' },
  'label-title-only': { criterion: '3.3.2', title: 'Labels or Instructions', level: 'A' },
  'form-field-multiple-labels': { criterion: '3.3.2', title: 'Labels or Instructions', level: 'A' },
  'button-name': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'input-button-name': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'frame-title': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'aria-allowed-attr': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'aria-required-attr': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'aria-required-children': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'aria-required-parent': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'aria-roles': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'aria-valid-attr-value': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'aria-valid-attr': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
  'aria-hidden-focus': { criterion: '4.1.2', title: 'Name, Role, Value', level: 'A' },
};

const UNMAPPED_TITLE = 'Rule without a WCAG 2.2 mapping';

export function mappingFor(ruleId: string): {
  criterion: string;
  title: string;
  level: 'A' | 'AA' | 'AAA' | 'unmapped';
} {
  const mapped = WCAG_RULES[ruleId];
  return (
    mapped ?? {
      criterion: 'unmapped',
      title: UNMAPPED_TITLE,
      level: 'unmapped',
    }
  );
}

export interface AccessibilityReportInput {
  projectId: string;
  generatedAt: string;
  summary: AccessibilitySummary;
}

export function buildAccessibilityReport(input: AccessibilityReportInput): AccessibilityReport {
  const rows: AccessibilityReportRow[] = input.summary.rows.map((row) => {
    const mapping = mappingFor(row.ruleId);
    return {
      ...row,
      criterion: mapping.criterion,
      criterionTitle: mapping.title,
      level: mapping.level,
    };
  });
  const byCriterion = new Map<string, AccessibilityCriterion>();
  for (const row of rows) {
    const existing = byCriterion.get(row.criterion) ?? {
      criterion: row.criterion,
      title: row.criterionTitle,
      level: row.level,
      open: 0,
      rules: [],
    };
    existing.open += row.open;
    if (!existing.rules.includes(row.ruleId)) existing.rules.push(row.ruleId);
    byCriterion.set(row.criterion, existing);
  }
  const criteria = [...byCriterion.values()]
    .map((criterion) => ({ ...criterion, rules: [...criterion.rules].sort() }))
    .sort((left, right) =>
      `${left.criterion}:${left.title}`.localeCompare(`${right.criterion}:${right.title}`),
    );
  const allFindings = rows.reduce((sum, row) => sum + row.open + row.accepted + row.suppressed, 0);
  const verdict =
    rows.length === 0 ? 'not_measured' : allFindings === 0 ? 'conformant' : 'nonconformant';
  return {
    schemaVersion: '1',
    projectId: input.projectId,
    branch: input.summary.branch,
    generatedAt: input.generatedAt,
    verdict,
    totals: { ...input.summary.totals },
    rows,
    criteria,
    unmappedRules: [
      ...new Set(rows.filter((row) => row.level === 'unmapped').map((row) => row.ruleId)),
    ].sort(),
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * The report as one self-contained HTML page: no scripts, no external fetches, every value
 * escaped, and the same model the JSON carries so the two cannot disagree.
 */
export function renderAccessibilityReportHtml(report: AccessibilityReport): string {
  const criteriaRows = report.criteria
    .map(
      (criterion) =>
        `<tr><th scope="row">${escapeHtml(criterion.criterion)}</th><td>${escapeHtml(criterion.title)}</td><td>${escapeHtml(criterion.level)}</td><td>${String(criterion.open)}</td><td>${escapeHtml(criterion.rules.join(', '))}</td></tr>`,
    )
    .join('');
  const findingRows = report.rows
    .map(
      (row) =>
        `<tr><th scope="row">${escapeHtml(row.ruleId)}</th><td>${escapeHtml(row.severity)}</td><td>${escapeHtml(row.level)}</td><td>${escapeHtml(row.criterion)} ${escapeHtml(row.criterionTitle)}</td><td>${escapeHtml(row.path ?? '')}</td><td>${String(row.open)}</td><td>${String(row.accepted)}</td><td>${String(row.suppressed)}</td></tr>`,
    )
    .join('');
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`,
    '<meta name="referrer" content="no-referrer">',
    `<title>WCAG 2.2 AA report - ${escapeHtml(report.projectId)}</title>`,
    '<style>body{font-family:system-ui,sans-serif;margin:2rem;line-height:1.5}table{width:100%;border-collapse:collapse;font-size:.875rem}th,td{text-align:start;padding:.375rem .5rem;border-top:1px solid #d4d4d4;vertical-align:top}thead th{font-size:.75rem;text-transform:uppercase}.verdict{font-size:1.125rem;font-weight:700}</style>',
    '</head>',
    '<body>',
    '<main>',
    `<header><h1>WCAG 2.2 AA evidence report</h1><p>Project ${escapeHtml(report.projectId)} · branch ${escapeHtml(report.branch)} · generated ${escapeHtml(report.generatedAt)} UTC</p><p class="verdict">Verdict: ${escapeHtml(report.verdict)}</p></header>`,
    `<p>Open findings: critical ${String(report.totals.critical)}, high ${String(report.totals.high)}, medium ${String(report.totals.medium)}, low ${String(report.totals.low)}, info ${String(report.totals.info)}. Unmapped rules: ${String(report.unmappedRules.length)}.</p>`,
    report.criteria.length === 0
      ? '<p>No criteria have a finding.</p>'
      : `<section aria-label="Success criteria"><h2>Success criteria</h2><table><thead><tr><th scope="col">Criterion</th><th scope="col">Title</th><th scope="col">Level</th><th scope="col">Open</th><th scope="col">Rules</th></tr></thead><tbody>${criteriaRows}</tbody></table></section>`,
    report.rows.length === 0
      ? '<p>No accessibility run was recorded for this branch, so conformance is not measured.</p>'
      : `<section aria-label="Findings"><h2>Findings</h2><table><thead><tr><th scope="col">Rule</th><th scope="col">Severity</th><th scope="col">Level</th><th scope="col">Criterion</th><th scope="col">Page</th><th scope="col">Open</th><th scope="col">Accepted</th><th scope="col">Suppressed</th></tr></thead><tbody>${findingRows}</tbody></table></section>`,
    '<footer>A report from Lupin. It does not update, makes no network requests and runs no script.</footer>',
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
