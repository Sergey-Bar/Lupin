/**
 * `pnpm eval:gate` — the deterministic eval regression gate run on every change.
 *
 * Reads `docs/quality/eval-gate.json`, compares each suite's candidate run against its
 * baseline through `compareEvalRuns`, and fails on a credible regression, an
 * insufficient comparison, or a suite below its recorded pass-rate target.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {string} name
 * @param {string} fallback
 * @returns {string}
 */
function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

async function compare() {
  const entry = path.join(root, 'packages', 'reporting', 'dist', 'index.js');
  const module = await import(pathToFileURL(entry).href);
  return module.compareEvalRuns;
}

/**
 * @param {{ overall: { candidate?: { estimate?: number } } }} comparison
 * @returns {number | null}
 */
function rateOf(comparison) {
  return comparison.overall.candidate?.estimate ?? null;
}

/**
 * @param {{ targetPassRate: number }} suite
 * @param {{ verdict: string; reasons: string[] }} comparison
 * @param {number | null} rate
 * @returns {string | null}
 */
function suiteFailure(suite, comparison, rate) {
  if (comparison.verdict !== 'pass') {
    return `verdict=${comparison.verdict}${comparison.reasons.length > 0 ? `: ${comparison.reasons.join('; ')}` : ''}`;
  }
  if (rate === null || rate < suite.targetPassRate) {
    return `candidate pass rate ${rate === null ? 'unknown' : rate.toFixed(3)} is below target ${String(suite.targetPassRate)}`;
  }
  return null;
}

const file = argument('--file', path.join('docs', 'quality', 'eval-gate.json'));
const document = JSON.parse(readFileSync(path.resolve(root, file), 'utf8'));
const compareEvalRuns = await compare();
const options = {
  seed: document.seed,
  maxRegression: document.maxRegression,
  minAttempts: document.minAttempts,
};
let failed = false;
for (const suite of document.suites) {
  const comparison = compareEvalRuns(suite.baseline, suite.candidate, options);
  const rate = rateOf(comparison);
  const failure = suiteFailure(suite, comparison, rate);
  console.log(
    `eval:gate ${suite.name}: ${comparison.verdict} (candidate ${rate === null ? 'n/a' : rate.toFixed(3)}, target ${String(suite.targetPassRate)})`,
  );
  if (failure !== null) {
    failed = true;
    console.error(`  - ${failure}`);
  }
}
if (failed) {
  console.error('eval:gate failed');
  process.exit(1);
}
console.log(`eval:gate passed (${String(document.suites.length)} suite(s))`);
