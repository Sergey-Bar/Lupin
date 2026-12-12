import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditToolMatrix,
  citedPaths,
  declaredCounts,
  parseToolMatrix,
  recipeIdForLabel,
  targetLevels,
} from './tool-matrix-audit.mjs';

const HEADER = [
  '| Category | Tool | Current | Target | Evidence |',
  '| --- | --- | --- | --- | --- |',
];

/** @param {...string} rows */
function matrix(...rows) {
  return [...HEADER, ...rows].join('\n');
}

const RECIPES = [
  { id: 'playwright', support: 'execute' },
  { id: 'k6-load', support: 'execute' },
  { id: 'alpine-smoke', support: 'execute' },
];

test('the parser reads data rows and skips the header and separator', () => {
  const rows = parseToolMatrix(
    matrix(
      '| Browser | Playwright | ingest | execute | `packages/reporter/src/adapters/playwright-json.ts` |',
    ),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.tool, 'Playwright');
  assert.equal(rows[0]?.target, 'execute');
});

test('a target qualifier is not a sixth level, and an em dash is no level', () => {
  assert.deepEqual(targetLevels('execute (isolated)'), ['execute']);
  assert.deepEqual(targetLevels('execute, ingest'), ['execute', 'ingest']);
  assert.deepEqual(targetLevels('—'), []);
});

test('only path-shaped backticks are cited, so a tool name is not a missing file', () => {
  assert.deepEqual(
    citedPaths('catalog `playwright`; `packages/reporter/src/adapters/playwright-json.ts`'),
    ['packages/reporter/src/adapters/playwright-json.ts'],
  );
  assert.deepEqual(citedPaths('`catalog`, `not-a-path`'), []);
});

test('the label maps to the recipe whose id differs', () => {
  assert.equal(recipeIdForLabel('k6'), 'k6-load');
  assert.equal(recipeIdForLabel('Playwright'), 'playwright');
  assert.equal(recipeIdForLabel('OWASP ZAP'), 'zap-baseline');
});

test('an execute target with no recipe is a finding, and one with a recipe is not', () => {
  const missing = auditToolMatrix({
    markdown: matrix('| Browser | Playwright | ingest | execute | `packages/reporter/src/x.ts` |'),
    recipes: [],
    exists: () => true,
  });
  assert.ok(missing.findings.some((finding) => finding.kind === 'no-recipe'));

  const present = auditToolMatrix({
    markdown: matrix('| Performance | k6 | detect | execute | `apps/runner/src/k6-execution.ts` |'),
    recipes: RECIPES,
    exists: () => true,
  });
  assert.deepEqual(present.findings, []);
});

test('a cited evidence path that does not exist is a finding', () => {
  const result = auditToolMatrix({
    markdown: matrix('| Unit | Vitest | ingest | ingest | `packages/reporter/src/gone.ts` |'),
    recipes: RECIPES,
    exists: (path) => path !== 'packages/reporter/src/gone.ts',
  });
  assert.ok(result.findings.some((finding) => finding.kind === 'missing-evidence'));
});

test('an unknown level and a row with no level are both findings', () => {
  const result = auditToolMatrix({
    markdown: matrix(
      '| Unit | Vitest | ingest | probably | none |',
      '| Unit | Jest | ingest | — | none |',
    ),
    recipes: RECIPES,
    exists: () => true,
  });
  assert.ok(result.findings.some((finding) => finding.kind === 'invalid-level'));
  assert.ok(result.findings.some((finding) => finding.kind === 'no-level'));
});

test('the declared counts are read from prose even when the sentence wraps', () => {
  assert.deepEqual(
    declaredCounts('46 tools: **36 targeted `execute`**, **7 `ingest`**, **3\n`deferred`**.'),
    { execute: 36, ingest: 7, deferred: 3 },
  );
});

test('a count below the declared target is a finding', () => {
  const result = auditToolMatrix({
    markdown: matrix('| Performance | k6 | detect | execute | `apps/runner/src/k6-execution.ts` |'),
    recipes: RECIPES,
    exists: () => true,
    required: { execute: 36, ingest: 7, deferred: 3 },
  });
  assert.equal(result.counts.execute, 1);
  assert.ok(result.findings.some((finding) => finding.kind === 'count-low'));
});

test('an empty matrix is a finding rather than a vacuous pass', () => {
  const result = auditToolMatrix({ markdown: '', recipes: RECIPES, exists: () => true });
  assert.deepEqual(
    result.findings.map((finding) => finding.kind),
    ['empty-matrix'],
  );
});
