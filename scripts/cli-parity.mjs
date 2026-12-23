#!/usr/bin/env node

/**
 * CLI parity matrix: every API route with its CLI command(s) and its CI evidence path.
 *
 * Reads `docs/quality/authz-matrix.json` (the generated route list) and the command table in
 * `tools/lupin-cli/src/cli.ts`, and writes `docs/quality/cli-parity.json`. A route with no CLI
 * command is covered by its evidence test (a CI path); a route with neither is a gap and the
 * check fails. The mapping from route to command is declared here, next to the reasons, because
 * which `lupin` command calls which endpoint is a product decision rather than a parse.
 *
 *   node scripts/cli-parity.mjs --write   rewrite the matrix (deliberate)
 *   node scripts/cli-parity.mjs           check the committed matrix is current and gap-free
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MATRIX = 'docs/quality/cli-parity.json';
const AUTHZ = 'docs/quality/authz-matrix.json';
const CLI_SOURCE = 'tools/lupin-cli/src/cli.ts';

/** Exact `METHOD path` rows a CLI command calls, read from the commands and their tests. */
export const CLI_ROUTES = [
  {
    command: 'results',
    routes: ['POST /api/v1/projects/:id/tests/reports', 'POST /api/v1/projects/:id/health/reports'],
  },
  {
    command: 'upload',
    routes: ['POST /api/v1/projects/:id/tests/reports', 'POST /api/v1/projects/:id/health/reports'],
  },
  { command: 'test', routes: ['POST /api/v1/projects/:id/tests/reports'] },
  { command: 'shard', routes: ['POST /api/v1/projects/:id/shards/plan'] },
  { command: 'gate', routes: ['POST /api/v1/projects/:id/health/gate/report'] },
  {
    command: 'verdict',
    routes: [
      'GET /api/v1/projects',
      'GET /api/v1/branch-verdict',
      'POST /api/v1/projects/:id/branch-verdict',
    ],
  },
  { command: 'diff-guard', routes: ['POST /api/v1/projects/:id/health/diff-guard'] },
  { command: 'deploy', routes: ['POST /api/v1/projects/:id/delivery/deployments'] },
  { command: 'agent-config', routes: ['POST /api/v1/projects/:id/health/agent-config'] },
  { command: 'test-hygiene', routes: ['POST /api/v1/projects/:id/health/test-hygiene'] },
  {
    command: 'run',
    routes: [
      'GET /api/v1/projects/:id/scan',
      'POST /api/v1/runs/plan',
      'POST /api/v1/runs',
      'GET /api/v1/runs/:runId',
      'GET /api/v1/tools',
    ],
  },
  { command: 'tools', routes: ['GET /api/v1/tools'] },
  { command: 'doctor', routes: ['GET /api/v1/health', 'GET /api/v1/runs', 'GET /api/v1/tools'] },
  { command: 'quality', routes: ['GET /api/v1/quality/index'] },
  { command: 'report', routes: ['GET /api/v1/projects/:id/cockpit/report.html'] },
];

/** Commands that need no server at all: their CI path is their own test. */
export const OFFLINE_COMMANDS = {
  check: 'apps/api/src/check-command.test.ts',
  check_demo: 'tools/lupin-cli/src/cli.test.ts',
  impact: 'tools/lupin-cli/src/impact.test.ts',
  proof: 'tools/lupin-cli/src/proof-verify.test.ts',
  recipe: 'tools/lupin-cli/src/recipe-command.test.ts',
  mobile: 'tools/lupin-cli/src/mobile-command.test.ts',
};

/** A route whose evidence test the authz scan could not name from the path alone. */
const EVIDENCE_FALLBACK = {
  'POST /api/v1/auth/token-logout': 'apps/api/src/routes/access.test.ts',
};

/** @typedef {{ method: string, path: string, access?: string, evidenceTest?: string | null }} AuthzRoute */
/** @typedef {{ command: string, calls: string[], ci: string | null }} CommandParity */
/** @typedef {{ method: string, path: string, access?: string, cli: string[], ci: string | null, parity: string }} ParityRoute */
/** @typedef {{ version: number, what: string, sources: string[], summary: { routes: number, withCli: number, withCi: number, gaps: number }, commands: CommandParity[], offline: Array<{ command: string, ci: string, exists: boolean }>, routes: ParityRoute[], gaps: string[] }} CliParity */

/** Read the command names from the COMMANDS table in `cli.ts`. */
/**
 * @param {string} source
 * @returns {string[]}
 */
export function cliCommands(source) {
  const match = /const COMMANDS[\s\S]*?=\s*\{([\s\S]*?)\n\};/u.exec(source);
  if (match === null) throw new Error('cli.ts has no COMMANDS table');
  const commands = [];
  for (const line of (match[1] ?? '').split('\n')) {
    const trimmed = line.trim();
    if (
      trimmed === '' ||
      trimmed.startsWith('//') ||
      trimmed.startsWith('/*') ||
      trimmed.startsWith('*')
    )
      continue;
    const key =
      /^(?:'([^']+)'|([A-Za-z0-9_-]+))\s*:/u.exec(trimmed) ??
      /^(?:'([^']+)'|([A-Za-z0-9_-]+))\s*,?$/u.exec(trimmed);
    if (key !== null) commands.push(key[1] ?? key[2]);
  }
  return [...new Set(commands)].sort();
}

/**
 * @param {string} rootDir
 * @param {AuthzRoute} route
 * @param {Map<string, string[]>} byRoute
 * @returns {ParityRoute}
 */
function parityRoute(rootDir, route, byRoute) {
  const key = `${route.method} ${route.path}`;
  const cli = [...(byRoute.get(key) ?? [])].sort();
  const ci =
    typeof route.evidenceTest === 'string' && route.evidenceTest !== ''
      ? route.evidenceTest
      : (/** @type {Record<string, string>} */ (EVIDENCE_FALLBACK)[key] ?? null);
  const ciExists = ci !== null && existsSync(path.join(rootDir, ci));
  return {
    method: route.method,
    path: route.path,
    access: route.access,
    cli,
    ci,
    parity: cli.length > 0 ? (ciExists ? 'cli+ci' : 'cli') : ciExists ? 'ci' : 'gap',
  };
}

/**
 * @param {Set<string>} commandSet
 */
function assertKnownCommands(commandSet) {
  for (const entry of CLI_ROUTES) {
    if (!commandSet.has(entry.command))
      throw new Error(`cli-parity names unknown command ${entry.command}`);
  }
}

/** @returns {Map<string, string[]>} */
function routesByCommand() {
  const byRoute = new Map();
  for (const entry of CLI_ROUTES) {
    for (const route of entry.routes) {
      if (!byRoute.has(route)) byRoute.set(route, []);
      const list = byRoute.get(route);
      if (!list.includes(entry.command)) list.push(entry.command);
    }
  }
  return byRoute;
}

/**
 * @param {string} rootDir
 * @param {{ routes: AuthzRoute[] }} authzMatrix
 * @param {readonly string[]} commands
 * @returns {CliParity}
 */
export function buildCliParity(rootDir, authzMatrix, commands) {
  const commandSet = new Set(commands);
  assertKnownCommands(commandSet);
  const byRoute = routesByCommand();
  const routes = authzMatrix.routes
    .map((route) => parityRoute(rootDir, route, byRoute))
    .sort((left, right) =>
      `${left.method} ${left.path}`.localeCompare(`${right.method} ${right.path}`),
    );
  const gaps = routes.filter((route) => route.parity === 'gap');
  return {
    version: 1,
    what: 'Every API route with the CLI command that calls it and the CI test that exercises it. A row with neither is a gap.',
    sources: [AUTHZ, CLI_SOURCE],
    summary: {
      routes: routes.length,
      withCli: routes.filter((route) => route.cli.length > 0).length,
      withCi: routes.filter((route) => route.ci !== null).length,
      gaps: gaps.length,
    },
    commands: commands.map((command) => ({
      command,
      calls: (CLI_ROUTES.find((entry) => entry.command === command)?.routes ?? []).sort(),
      ci: /** @type {Record<string, string>} */ (OFFLINE_COMMANDS)[command] ?? null,
    })),
    offline: Object.entries(OFFLINE_COMMANDS)
      .filter(([command]) => commandSet.has(command))
      .map(([command, ci]) => ({ command, ci, exists: existsSync(path.join(rootDir, ci)) }))
      .sort((left, right) => left.command.localeCompare(right.command)),
    routes,
    gaps: gaps.map((route) => `${route.method} ${route.path}`),
  };
}

async function main() {
  const write = process.argv.includes('--write');
  const authz = JSON.parse(readFileSync(path.join(root, AUTHZ), 'utf8'));
  const commands = cliCommands(readFileSync(path.join(root, CLI_SOURCE), 'utf8'));
  const matrix = buildCliParity(root, authz, commands);
  const rendered = await format(JSON.stringify(matrix, null, 2), {
    ...(await resolveConfig(path.join(root, 'docs/quality/cli-parity.json'))),
    parser: 'json',
  });
  if (write) {
    writeFileSync(path.join(root, MATRIX), rendered);
    console.log(
      `${MATRIX}: ${String(matrix.summary.routes)} routes, ${String(matrix.summary.withCli)} with CLI, ${String(matrix.summary.gaps)} gaps`,
    );
  }
  if (matrix.gaps.length > 0) {
    console.error(
      `cli-parity: ${String(matrix.gaps.length)} route(s) have neither a CLI nor a CI path: ${matrix.gaps.join(', ')}`,
    );
    process.exitCode = 1;
    return;
  }
  if (!write) {
    const committed = existsSync(path.join(root, MATRIX))
      ? readFileSync(path.join(root, MATRIX), 'utf8')
      : '';
    if (committed !== rendered) {
      console.error(`${MATRIX} is stale; run pnpm cli:parity --write`);
      process.exitCode = 1;
    }
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main();
}
