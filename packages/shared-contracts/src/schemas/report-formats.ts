import { z } from 'zod/v4';

/**
 * The report format vocabulary — **one table, read by everything that names a format.**
 *
 * ## Why this file exists
 *
 * Four places spelled the same set of formats and disagreed about it:
 *
 *   - `apps/api/src/routes/reporter.ts` — `declaredFormat()` knew `junit`, `playwright`
 *     and nothing else, so a k6 summary reached the Playwright adapter and a ZAP report
 *     reached the **JUnit** one, which then answered "JUnit report contains no test
 *     cases" about a security scan;
 *   - `apps/runner/src/generic-spawn.ts` — `artifactKind()` labelled the runner's own
 *     artifacts `junit` and `k6-json`, two of them canonical and one not;
 *   - `apps/runner/src/execution.ts` — a second `artifactKind()`, labelling Playwright
 *     `playwright-json` and JUnit `junit`, in the same package;
 *   - `packages/projects/src/detect/types.ts` — `RESULT_FORMATS`, a fourth spelling that
 *     had to be edited in step with the other three or silently disagree.
 *
 * Each list was correct about the formats it had been written for and blind to the ones
 * added since, which is what a hand-maintained vocabulary does: it does not fail, it
 * quietly routes a real report to a parser that cannot read it.
 *
 * ## What this table decides, and what it deliberately does not
 *
 * It owns the **vocabulary**: the canonical id, the producer a result is attributed to,
 * the document encoding, the spellings callers use, and whether the format is one a
 * project scan can detect. It does **not** own parsing — `@lupin/reporter` owns the
 * adapters and maps an id onto one. The dependency runs leaf-ward for that reason: this
 * package is imported by the reporter, not the other way round.
 */

/**
 * Every producer a canonical result can be attributed to.
 *
 * A **producer** is who wrote the document; a **format** is the shape they wrote it in.
 * They are different questions and the table below maps one onto the other. `robot`,
 * `sarif` and `otel` are producers with no ingestible format **on this door** — SARIF is read
 * by the repository health door (`packages/reporter/src/adapters/sarif.ts`, `lupin upload
 * --format sarif`), not as a test run, and OTLP is not a test report at all — and
 * `generic` exists for a result whose writer could not be named. Naming them here rather
 * than omitting them is what makes their absence a decision rather than a gap.
 *
 * **`sarif-json` is the exception that proves the note above.** A scanner's findings are also
 * a run: `sarif-json.ts` maps one result to one attempt so Semgrep, Gitleaks, Trivy, Grype,
 * Nuclei and Dependency-Check reach the runner's verdict through the same door as a test
 * report. The health adapter stays the reader of severity and age; this one answers "did the
 * scan pass", and the two are different consumers of one document.
 */
export const REPORT_PRODUCERS = [
  'playwright',
  'junit',
  'robot',
  'k6',
  'zap',
  'allure',
  'ctrf',
  'jest',
  'vitest',
  'pytest',
  'cypress',
  'vstest',
  'nunit',
  'xunit',
  'cucumber',
  'go',
  'newman',
  'lighthouse',
  'axe',
  'pa11y',
  'jmeter',
  'artillery',
  'locust',
  'gatling',
  'backstop',
  'sarif',
  'otel',
  'generic',
  'legacy',
] as const;

export const ReportProducerSchema = z.enum(REPORT_PRODUCERS);
export type ReportProducer = z.infer<typeof ReportProducerSchema>;

/** How a format's bytes are encoded, which is what a mislabelled upload is caught on. */
export const REPORT_ENCODINGS = ['json', 'xml', 'csv', 'text'] as const;

/**
 * One ingestible format.
 *
 * `spellings` are the values a caller may send in `format=` or `artifactType=`. More than
 * one per format because more than one is in the wild and **none of them is wrong**: they
 * are two field names for one piece of information, and a door that refused a spelling
 * would reject a real report with a message about the wrong thing. `xml` is listed under
 * JUnit for the same reason, and it is genuinely ambiguous — which is why the door says
 * so rather than guessing when a document declares nothing.
 *
 * `detectable` marks the formats `packages/projects` recognises as a project's own
 * output. It is false for Playwright, which that scanner does not walk for, and for the
 * legacy upload, which is a wire shape rather than a file. Deriving `RESULT_FORMATS` from
 * this flag is what stops the two lists drifting.
 */
export const REPORT_FORMATS = [
  {
    id: 'junit-xml',
    producer: 'junit',
    encoding: 'xml',
    spellings: ['junit', 'junit-xml', 'xml'],
    detectable: true,
  },
  {
    id: 'playwright-json',
    producer: 'playwright',
    encoding: 'json',
    spellings: ['playwright', 'playwright-json'],
    detectable: false,
  },
  {
    id: 'k6-json',
    producer: 'k6',
    encoding: 'json',
    spellings: ['k6', 'k6-json', 'k6-summary'],
    detectable: true,
  },
  {
    id: 'zap-xml',
    producer: 'zap',
    encoding: 'xml',
    spellings: ['zap', 'zap-xml'],
    detectable: true,
  },
  {
    id: 'sarif-json',
    producer: 'sarif',
    encoding: 'json',
    spellings: ['sarif', 'sarif-json'],
    // Not detected from a file name: `results.sarif` is a scanner's output, not a project's own.
    detectable: false,
  },
  {
    id: 'axe-json',
    producer: 'axe',
    encoding: 'json',
    spellings: ['axe', 'axe-json', 'axe-core'],
    // `axe.json` is a saved scan, not a project's own test output.
    detectable: false,
  },
  {
    id: 'pa11y-json',
    producer: 'pa11y',
    encoding: 'json',
    spellings: ['pa11y', 'pa11y-json'],
    detectable: false,
  },
  {
    id: 'jmeter-xml',
    producer: 'jmeter',
    encoding: 'xml',
    spellings: ['jmeter', 'jmeter-xml', 'jtl'],
    // A `.jtl` is a results file whose format the run decides; not a project's own output.
    detectable: false,
  },
  {
    id: 'artillery-json',
    producer: 'artillery',
    encoding: 'json',
    spellings: ['artillery', 'artillery-json'],
    detectable: false,
  },
  {
    id: 'locust-csv',
    producer: 'locust',
    encoding: 'csv',
    spellings: ['locust', 'locust-csv'],
    // Locust writes `*_stats.csv`; a CSV from an unknown tool is not this one.
    detectable: false,
  },
  {
    id: 'backstop-json',
    producer: 'backstop',
    encoding: 'json',
    spellings: ['backstop', 'backstopjs', 'backstop-json'],
    detectable: false,
  },
  {
    id: 'gatling-log',
    producer: 'gatling',
    encoding: 'text',
    spellings: ['gatling', 'gatling-log', 'simulation-log'],
    detectable: false,
  },
  { id: 'legacy-upload', producer: 'legacy', encoding: 'json', spellings: [], detectable: false },
  {
    id: 'allure-results',
    producer: 'allure',
    encoding: 'json',
    spellings: ['allure', 'allure-results'],
    detectable: false,
  },
  {
    id: 'ctrf-json',
    producer: 'ctrf',
    encoding: 'json',
    spellings: ['ctrf', 'ctrf-json'],
    detectable: false,
  },
  {
    id: 'jest-json',
    producer: 'jest',
    encoding: 'json',
    spellings: ['jest', 'jest-json'],
    detectable: false,
  },
  {
    id: 'vitest-json',
    producer: 'vitest',
    encoding: 'json',
    spellings: ['vitest', 'vitest-json'],
    detectable: false,
  },
  {
    id: 'pytest-json',
    producer: 'pytest',
    encoding: 'json',
    spellings: ['pytest', 'pytest-json', 'pytest-json-report'],
    detectable: false,
  },
  // Cypress has no JSON reporter of its own; Mochawesome is the one its projects use.
  {
    id: 'mochawesome-json',
    producer: 'cypress',
    encoding: 'json',
    spellings: ['mochawesome', 'mochawesome-json', 'cypress'],
    detectable: false,
  },
  // Plan 1795712849115 task 11: .NET, BDD, Go, API and web-performance producers.
  {
    id: 'trx-xml',
    producer: 'vstest',
    encoding: 'xml',
    spellings: ['trx', 'trx-xml', 'vstest', 'mstest'],
    detectable: true,
  },
  {
    id: 'nunit-xml',
    producer: 'nunit',
    encoding: 'xml',
    spellings: ['nunit', 'nunit3', 'nunit-xml'],
    detectable: false,
  },
  {
    id: 'xunit-xml',
    producer: 'xunit',
    encoding: 'xml',
    spellings: ['xunit', 'xunit-xml', 'xunit.net'],
    detectable: false,
  },
  {
    id: 'cucumber-json',
    producer: 'cucumber',
    encoding: 'json',
    spellings: ['cucumber', 'cucumber-json'],
    detectable: false,
  },
  {
    id: 'robot-xml',
    producer: 'robot',
    encoding: 'xml',
    spellings: ['robot', 'robot-xml', 'robotframework'],
    // Robot writes `output.xml`, a name too common to claim from a file name alone.
    detectable: false,
  },
  {
    id: 'go-test-json',
    producer: 'go',
    encoding: 'json',
    spellings: ['go-test', 'go-test-json', 'test2json', 'gotest'],
    detectable: false,
  },
  {
    id: 'newman-json',
    producer: 'newman',
    encoding: 'json',
    spellings: ['newman', 'newman-json', 'postman'],
    detectable: false,
  },
  {
    id: 'lighthouse-json',
    producer: 'lighthouse',
    encoding: 'json',
    spellings: ['lighthouse', 'lighthouse-json', 'lhr'],
    detectable: false,
  },
] as const;

export type ReportFormatId = (typeof REPORT_FORMATS)[number]['id'];
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export type ReportEncoding = (typeof REPORT_ENCODINGS)[number];

export const ReportFormatIdSchema = z.enum(
  REPORT_FORMATS.map((format) => format.id) as [ReportFormatId, ...ReportFormatId[]],
);

/** Every canonical id, in the table's order. */
export const REPORT_FORMAT_IDS: readonly ReportFormatId[] = REPORT_FORMATS.map(
  (format) => format.id,
);

/**
 * The formats a project scan can detect — the source `packages/projects`' `RESULT_FORMATS`
 * is derived from, so the two cannot disagree.
 */
export const DETECTABLE_REPORT_FORMAT_IDS: readonly ReportFormatId[] = REPORT_FORMATS.filter(
  (format) => format.detectable,
).map((format) => format.id);

/** @param id @returns the row, or `undefined` for an id this build does not read. */
export function reportFormatById(id: string): ReportFormat | undefined {
  return REPORT_FORMATS.find((format) => format.id === id);
}

/**
 * The format a declared spelling names, or `undefined` when the caller declared nothing
 * this build recognises.
 *
 * `undefined` and `''` are the same answer on purpose: a door that treated an
 * unrecognised spelling as a *refusal* would break every caller who sends a format added
 * by a newer producer, and one that treated it as a match would route it anywhere. The
 * caller falls back to the filename and then the content, and says which it used.
 *
 * @param spelling lower-cased, trimmed
 */
export function reportFormatForSpelling(spelling: string): ReportFormat | undefined {
  const wanted = spelling.trim().toLowerCase();
  return REPORT_FORMATS.find((format) => format.spellings.some((known) => known === wanted));
}
