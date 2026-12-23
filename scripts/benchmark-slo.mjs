/**
 * `pnpm benchmark:slo` — a reproducible synthetic-volume check of the hot run-list query.
 *
 * It runs on PGlite so every developer host can record the same scenario. The reference
 * install volume (10k projects / 1M runs / 100M results) is not claimed by this local
 * profile; the JSON records the scenario and its scope explicitly.
 */
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFromApi = createRequire(path.join(root, 'apps/api/package.json'));
const pgliteEntry = requireFromApi.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pgliteEntry).href);

/**
 * @param {string} name
 * @param {string} fallback
 * @returns {string}
 */
function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

/**
 * @param {number[]} sorted
 * @param {number} fraction
 * @returns {number}
 */
function percentile(sorted, fraction) {
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1);
  return sorted[Math.max(0, index)];
}

const runs = Number(argument('--runs', '10000'));
const iterations = Number(argument('--iterations', '200'));
const p95SloMs = Number(argument('--slo-p95-ms', '200'));
const db = new PGlite();
await db.exec(`
  CREATE TABLE runs (
    id text PRIMARY KEY,
    workspace_id text NOT NULL,
    status text NOT NULL,
    created_at timestamptz NOT NULL
  );
  CREATE INDEX runs_workspace_created_idx ON runs (workspace_id, created_at DESC);
  INSERT INTO runs (id, workspace_id, status, created_at)
  SELECT 'run-' || g, 'ws-' || (g % 20), CASE WHEN g % 7 = 0 THEN 'failed' ELSE 'passed' END,
         now() - (g || ' seconds')::interval
  FROM generate_series(1, ${String(runs)}) g;
`);
const latencies = [];
for (let i = 0; i < iterations; i += 1) {
  const started = performance.now();
  await db.query(
    `SELECT id, status FROM runs WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [`ws-${String(i % 20)}`],
  );
  latencies.push(performance.now() - started);
}
await db.close();
const sorted = [...latencies].sort((left, right) => left - right);
const observed = {
  iterations,
  p50Ms: Number(percentile(sorted, 0.5).toFixed(3)),
  p95Ms: Number(percentile(sorted, 0.95).toFixed(3)),
  maxMs: Number(percentile(sorted, 1).toFixed(3)),
};
const passed = observed.p95Ms <= p95SloMs;
const document = {
  version: 1,
  what: 'Synthetic-volume benchmark record for the hot run-list query. The reference-install target volume is named separately; this record is the local PGlite profile.',
  recordedAt: new Date().toISOString(),
  seed: 20261219,
  scenario: {
    query: 'SELECT id, status FROM runs WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 50',
    rows: runs,
    workspaces: 20,
    environment: 'local development host, PGlite (in-process PostgreSQL)',
    scope: `synthetic smoke (${String(runs)} runs); reference-install volume not measured`,
  },
  targetVolume: { projects: 10000, runs: 1000000, results: 100000000 },
  slo: { metric: 'p95', unit: 'ms', max: p95SloMs },
  observed,
  passed,
};
const output = `${JSON.stringify(document, null, 2)}\n`;
const outPath = path.join(root, 'docs/quality/benchmark-slo.json');
if (process.argv.includes('--write')) {
  writeFileSync(outPath, output);
  console.log(`wrote ${path.relative(root, outPath)}: p95 ${String(observed.p95Ms)} ms`);
}
if (!passed) {
  console.error(`benchmark SLO failed: p95 ${String(observed.p95Ms)} ms > ${String(p95SloMs)} ms`);
  process.exit(1);
}
console.log(
  `benchmark (${String(runs)} runs, ${String(iterations)} queries): p50 ${String(observed.p50Ms)} ms, p95 ${String(observed.p95Ms)} ms, max ${String(observed.maxMs)} ms`,
);
