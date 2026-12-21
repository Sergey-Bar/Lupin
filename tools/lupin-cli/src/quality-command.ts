import { optional, parseOptions } from './args.js';
import type { Io } from './commands.js';
import { EXIT, usage, type ExitCode } from './errors.js';
import { send } from './http.js';
import { resolveTarget } from './target.js';

/**
 * `lupin quality [--window 7d|30d] [--project <id>] [--json]`
 *
 * The one number a person asks for, with the six dimensions under it. A dimension the install
 * could not measure is printed as `unknown`, never omitted: the API returns all six, and a
 * command that dropped the unmeasured ones would make the index look better than it is.
 *
 * `release` is not a window this install computes yet; refusing it is better than silently
 * answering a 7-day question when the caller asked about a release.
 */

interface Dimension {
  dimension?: unknown;
  label?: unknown;
  weight?: unknown;
  score?: unknown;
  confidence?: unknown;
  status?: unknown;
  delta?: unknown;
  readings?: unknown;
}

interface Driver {
  dimension?: unknown;
  key?: unknown;
  label?: unknown;
  contribution?: unknown;
  direction?: unknown;
  score?: unknown;
  action?: unknown;
}

interface Answer {
  window?: unknown;
  composite?: unknown;
  confidence?: unknown;
  delta?: unknown;
  dimensions?: unknown;
  drivers?: unknown;
  suggestedAction?: unknown;
  unavailable?: unknown;
}

const text = (value: unknown, fallback = '-'): string =>
  value === null || value === undefined || value === '' ? fallback : String(value);

const number = (value: unknown): string =>
  typeof value === 'number' && Number.isFinite(value) ? value.toFixed(1) : '-';

function parseWindow(value: string | undefined): string {
  const window = value ?? '7d';
  if (window !== '7d' && window !== '30d') {
    throw usage('--window is 7d or 30d; the release window is not computed on this install yet');
  }
  return window;
}

function formatDimension(dimension: Dimension): string {
  const delta =
    typeof dimension.delta === 'number'
      ? `  ${dimension.delta > 0 ? '+' : ''}${number(dimension.delta)}`
      : '';
  return (
    `  ${text(dimension.label, text(dimension.dimension)).padEnd(12)} ` +
    `${number(dimension.score).padStart(5)}  ${text(dimension.status)}${delta}`
  );
}

function printDimensions(io: Io, dimensions: Dimension[]): void {
  for (const dimension of dimensions) io.out(formatDimension(dimension));
}

function printDrivers(io: Io, drivers: Driver[]): void {
  if (drivers.length === 0) return;
  io.out('Drivers:');
  for (const driver of drivers) {
    io.out(
      `  ${text(driver.direction) === 'up' ? '+' : '-'} ${number(Math.abs(Number(driver.contribution)))}  ${text(driver.label)}`,
    );
  }
}

function printNextAction(io: Io, action: Driver | null | undefined): void {
  if (action !== null && action !== undefined) {
    io.out(`Next: ${text(action.action)} (+${number(action.contribution)} expected on the index)`);
  } else {
    io.out('Next: no action has a measurable expected gain — every reading is at its target.');
  }
}

function printUnavailable(io: Io, unavailable: string[]): void {
  if (unavailable.length > 0) {
    io.out(`Not measured on this install: ${unavailable.join(', ')}`);
  }
}

export async function quality(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, {
    values: ['window', 'project'],
    switches: ['json'],
  });
  const window = parseWindow(optional(parsed, 'window'));
  const target = resolveTarget(io.env, optional(parsed, 'project'));
  const url = new URL('/api/v1/quality/index', target.origin);
  url.searchParams.set('projectId', target.project);
  url.searchParams.set('days', window === '7d' ? '7' : '30');

  const body = (await send(io.fetch, target, url, { method: 'GET' })) as Answer | null;
  if (body === null) throw usage('The install answered with no quality index');

  if (parsed.switches.has('json')) {
    io.out(JSON.stringify(body, null, 2));
    return EXIT.ok;
  }

  io.out(
    `Quality Index (${text(body.window, window)}): ${number(body.composite)} / 100` +
      ` (confidence ${number(body.confidence)}%)`,
  );
  printDimensions(io, Array.isArray(body.dimensions) ? (body.dimensions as Dimension[]) : []);
  printDrivers(io, Array.isArray(body.drivers) ? (body.drivers as Driver[]) : []);
  printNextAction(io, body.suggestedAction as Driver | null | undefined);
  printUnavailable(io, Array.isArray(body.unavailable) ? body.unavailable.map(String) : []);
  return EXIT.ok;
}
