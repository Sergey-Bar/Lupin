import type { QualityReport, QualityReportMetric } from '@lupin/shared-contracts';

/**
 * The Quality & Health report as a self-contained PDF.
 *
 * It renders the same long-format model the CSV and JSON carry, grouped by section, using the
 * PDF built-in Helvetica face and no external library. Every page is deterministic: the same
 * report produces the same bytes, so a CI artifact does not change when nothing did.
 *
 * Text outside printable ASCII is replaced with `?` rather than emitted as an encoding guess:
 * the report is a reading of recorded numbers, and a wrong byte in a PDF string would corrupt
 * the whole page for a character no consumer promised. Parentheses and backslashes are escaped
 * because PDF string literals treat them as delimiters.
 */
export function renderQualityReportPdf(report: QualityReport): Uint8Array {
  const rawLines = reportLines(report).flatMap((line) => wrapLine(line, 96));
  const pages = paginate(rawLines, 46);
  if (pages.length === 0) pages.push([]);

  const pageObjects = pages.map((pageLines) => {
    const stream = [
      'BT',
      '/F1 10 Tf',
      '48 744 Td',
      '14 TL',
      ...pageLines.map((line) => `(${escapePdfText(line)}) Tj T*`),
      'ET',
    ].join('\n');
    return stream;
  });

  const objectCount = 3 + pageObjects.length * 2;
  const objects = new Map<number, string>();
  const pageIds: number[] = [];
  for (const [index, stream] of pageObjects.entries()) {
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    pageIds.push(pageId);
    objects.set(
      pageId,
      [
        '<< /Type /Page',
        '/Parent 2 0 R',
        '/MediaBox [0 0 612 792]',
        '/Resources << /Font << /F1 3 0 R >> >>',
        `/Contents ${String(contentId)} 0 R >>`,
      ].join(' '),
    );
    objects.set(
      contentId,
      `<< /Length ${String(Buffer.byteLength(stream, 'latin1'))} >>\nstream\n${stream}\nendstream`,
    );
  }
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(
    2,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${String(id)} 0 R`).join(' ')}] /Count ${String(pages.length)} >>`,
  );
  objects.set(
    3,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  );

  const offsets = new Map<number, number>();
  let pdf = '%PDF-1.4\n%LUPIN-PDF\n';
  for (let id = 1; id <= objectCount; id += 1) {
    const body = objects.get(id);
    if (body === undefined) throw new Error(`missing PDF object ${String(id)}`);
    offsets.set(id, Buffer.byteLength(pdf, 'latin1'));
    pdf += `${String(id)} 0 obj\n${body}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${String(objectCount + 1)}\n0000000000 65535 f \n`;
  for (let id = 1; id <= objectCount; id += 1) {
    pdf += `${String(offsets.get(id) ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${String(objectCount + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefOffset)}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

function metricLine(metric: QualityReportMetric): string {
  const value =
    metric.value === null
      ? 'not measured'
      : `${String(metric.value)}${metric.unit === '' ? '' : ` ${metric.unit}`}`;
  const observed = metric.observedAt === null ? '' : ` | observed ${metric.observedAt}`;
  return `- ${metric.metric}: ${value} | window ${metric.window} | source ${metric.source}${observed}`;
}

function reportLines(report: QualityReport): string[] {
  const title =
    report.scope === 'project'
      ? `Quality & Health report - ${report.projectId ?? 'project'}`
      : 'Quality & Health report';
  const lines = [
    title,
    `Scope: ${report.scope} | Generated ${report.generatedAt} UTC | Schema ${report.schemaVersion}`,
    '',
  ];
  const sections = new Map<string, QualityReportMetric[]>();
  for (const metric of report.metrics) {
    const list = sections.get(metric.section) ?? [];
    list.push(metric);
    sections.set(metric.section, list);
  }
  if (sections.size === 0) {
    lines.push('No figures were measured for this report.');
    return lines;
  }
  for (const [section, metrics] of sections) {
    lines.push(section.toUpperCase());
    for (const metric of metrics) lines.push(metricLine(metric));
    lines.push('');
  }
  return lines;
}

export function escapePdfText(text: string): string {
  return text
    .replace(/[^\x20-\x7e]/gu, '?')
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)');
}

function pushLongWord(wrapped: string[], word: string, width: number): void {
  for (let index = 0; index < word.length; index += width) {
    wrapped.push(word.slice(index, index + width));
  }
}

function wrapLongWord(wrapped: string[], current: string, word: string, width: number): string {
  if (current !== '') wrapped.push(current);
  pushLongWord(wrapped, word, width);
  return '';
}

function appendWord(wrapped: string[], current: string, word: string, width: number): string {
  if (current === '') return word;
  if (current.length + 1 + word.length <= width) return `${current} ${word}`;
  wrapped.push(current);
  return word;
}

export function wrapLine(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const wrapped: string[] = [];
  let current = '';
  for (const word of line.split(/\s+/u)) {
    if (word.length > width) {
      current = wrapLongWord(wrapped, current, word, width);
      continue;
    }
    current = appendWord(wrapped, current, word, width);
  }
  if (current !== '') wrapped.push(current);
  return wrapped;
}

export function paginate(lines: readonly string[], perPage: number): string[][] {
  const pages: string[][] = [];
  for (let index = 0; index < lines.length; index += perPage) {
    pages.push(lines.slice(index, index + perPage));
  }
  return pages;
}
