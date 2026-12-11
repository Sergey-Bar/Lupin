import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

/**
 * Every alert names a runbook, and the runbook has the section it names.
 *
 * An alert without a runbook is a page at 03:00 with no next step; the annotation is a
 * promise a reader can follow, so it is checked rather than reviewed. The test lives in the
 * `scripts/lib/*.test.mjs` glob `test:integration` already runs, so a new alert is covered
 * without adding a gate.
 */

const root = path.resolve(import.meta.dirname, '../..');

/** @param {string} heading */
function slug(heading) {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');
}

/**
 * Every problem with the alert file's runbook annotations.
 *
 * @param {string} alerts the YAML text
 * @param {(relative: string) => string | null} read a runbook's text, or null when absent
 * @returns {string[]}
 */
export function runbookProblems(alerts, read) {
  return alerts
    .split(/\n\s+- alert: /u)
    .slice(1)
    .map((block) => blockProblem(block, read))
    .filter((problem) => problem !== null);
}

/**
 * What is wrong with one alert's runbook reference, or null when it resolves.
 *
 * @param {string} block one alert's YAML
 * @param {(relative: string) => string | null} read a runbook's text, or null when absent
 * @returns {string | null}
 */
function blockProblem(block, read) {
  const name = /^(\w+)/u.exec(block)?.[1] ?? '(unnamed)';
  const reference = /runbook:\s*(\S+)/u.exec(block)?.[1];
  if (reference === undefined) return `${name}: has no runbook annotation`;
  const [file, anchor] = reference.split('#');
  const text = file === undefined ? null : read(file);
  if (text === null) return `${name}: names a runbook that does not exist (${String(file)})`;
  if (anchor === undefined || anchor === '') return `${name}: names no section in ${String(file)}`;
  const headings = [...text.matchAll(/^## (.+)$/gmu)].map((match) => slug(match[1] ?? ''));
  return headings.includes(anchor) ? null : `${name}: ${String(file)} has no section #${anchor}`;
}

/**
 * @param {string} relative
 * @returns {string | null}
 */
function read(relative) {
  const file = path.join(root, relative);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

test('every alert names a runbook section that exists', () => {
  const alerts = readFileSync(path.join(root, 'infra/observability/alerts.yml'), 'utf8');
  assert.ok(alerts.includes('- alert:'), 'the alert file parsed nothing');
  assert.deepEqual(runbookProblems(alerts, read), []);
});

test('the detector reports an alert with no runbook', () => {
  const problems = runbookProblems('\n  - alert: Example\n    expr: up == 0\n', read);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? '', /no runbook/);
});

test('the detector reports a missing section', () => {
  const problems = runbookProblems(
    '\n  - alert: Example\n    annotations:\n      runbook: docs/operations/runbooks.md#nowhere\n',
    read,
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? '', /no section/);
});
