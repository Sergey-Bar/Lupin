import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { optional, parseOptions, required } from './args.js';
import { branchOf, commitOf, target, type Io } from './commands.js';
import { EXIT, usage } from './errors.js';
import { send } from './http.js';
import { projectUrl } from './target.js';

/**
 * `lupin results --file <path> [--format <format>] [--branch --commit --started-at]`
 *
 * Import results your runner already wrote, without re-running it and without naming a
 * format when the file says what it is. This is the one-minute path: point it at
 * `junit.xml`, `playwright-report/results.json` or an Allure result, and the report lands on
 * the same door `lupin test` uses.
 *
 * The format is a closed set the server reads (`TEST_FORMATS`), and the detection below only
 * chooses among those; a file it cannot recognise is a usage error that names the file, never
 * a guess that the server then refuses.
 */
const JSON_FORMATS: ReadonlyArray<readonly [string, (body: Record<string, unknown>) => boolean]> = [
  ['allure', (body) => typeof body['uuid'] === 'string' && typeof body['status'] === 'string'],
  [
    'playwright-json',
    (body) => Array.isArray(body['suites']) && typeof body['config'] === 'object',
  ],
  [
    'ctrf',
    (body) => {
      const results = body['results'];
      return (
        typeof results === 'object' &&
        results !== null &&
        !Array.isArray(results) &&
        (results as { tool?: unknown }).tool !== undefined
      );
    },
  ],
  ['jest', (body) => Array.isArray(body['testResults'])],
  ['vitest', (body) => typeof body['numTotalTests'] === 'number'],
  ['mochawesome', (body) => typeof body['stats'] === 'object' && Array.isArray(body['results'])],
];

const NAME_FORMATS: ReadonlyArray<readonly [RegExp, string]> = [
  [/playwright.*\.json$/iu, 'playwright-json'],
  [/junit.*\.xml$/iu, 'junit'],
  [/results?\.xml$/iu, 'junit'],
  [/\.trx$/iu, 'trx'],
  [/\.sarif$/iu, 'sarif'],
];

/**
 * The format a report file is, or `null` when the file does not say.
 *
 * Extension first for XML (cheap and unambiguous), then the JSON shape. A shape is a claim
 * only when it has the field the parser requires, so an unrelated JSON file is refused
 * rather than sent to a parser that will fail server-side.
 */
function allures(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as { uuid?: unknown }).uuid === 'string' &&
        typeof (item as { status?: unknown }).status === 'string',
    )
  );
}

/** The JSON shape's format, or null. Allure is checked first: it is a wrapper or an array. */
function jsonFormat(body: Record<string, unknown>): string | null {
  // Allure writes one file per result; the guide's `jq -s` joins them into an array.
  if (allures(body) || allures(body['results'])) return 'allure';
  for (const [format, matches] of JSON_FORMATS) if (matches(body)) return format;
  return null;
}

export function detectTestFormat(file: string, text: string): string | null {
  if (text.trimStart().startsWith('<')) return 'junit';
  try {
    const body = JSON.parse(text) as unknown;
    if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
      const format = jsonFormat(body as Record<string, unknown>);
      if (format !== null) return format;
    }
    if (allures(body)) return 'allure';
  } catch {
    // Not JSON; the name may still say.
  }
  for (const [pattern, format] of NAME_FORMATS) if (pattern.test(file)) return format;
  return null;
}

/** `lupin results --file <path> [--format <format>]` */
export async function results(argv: readonly string[], io: Io): Promise<number> {
  const parsed = parseOptions(argv, {
    values: ['project', 'format', 'file', 'branch', 'commit', 'started-at'],
  });
  const file = required(parsed, 'file');
  const destination = target(io, parsed);
  let bytes: Uint8Array<ArrayBuffer>;
  let format: string;
  try {
    const data = await readFile(path.resolve(io.cwd, file));
    bytes = new Uint8Array(data);
    format = optional(parsed, 'format') ?? detectTestFormat(file, data.toString('utf8')) ?? '';
  } catch {
    throw usage(`Report ${file} was not readable.`);
  }
  if (format === '') {
    throw usage(
      `Could not tell what format ${file} is. Pass --format with the test report format.`,
    );
  }
  const url = projectUrl(destination, '/tests/reports', {
    format,
    branch: branchOf(io, optional(parsed, 'branch')),
    commit: commitOf(io, optional(parsed, 'commit')),
    startedAt: optional(parsed, 'started-at') ?? io.now().toISOString(),
  });
  const answer = (await send(io.fetch, destination, url, {
    method: 'POST',
    body: bytes,
    contentType: 'application/octet-stream',
  })) as { tests?: { total?: number; failed?: number } } | null;
  const total = answer?.tests?.total;
  const failed = answer?.tests?.failed;
  io.out(
    total === undefined
      ? `Uploaded ${file} as ${format}.`
      : `Uploaded ${file} as ${format}: ${String(total)} test(s), ${String(failed ?? 0)} failed.`,
  );
  return EXIT.ok;
}
