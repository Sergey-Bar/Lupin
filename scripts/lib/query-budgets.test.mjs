import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const manifest = JSON.parse(
  readFileSync(path.join(root, 'docs/quality/query-budgets.json'), 'utf8'),
);

test('every query budget names a real counting test and its operation', () => {
  assert.ok(Array.isArray(manifest.budgets));
  assert.ok(manifest.budgets.length > 0);
  const seen = new Set();
  for (const budget of manifest.budgets) {
    const key = `${budget.route} ${budget.operation}`;
    assert.ok(!seen.has(key), `duplicate query budget: ${key}`);
    seen.add(key);
    assert.ok(Number.isInteger(budget.maxStatements) && budget.maxStatements > 0);
    const file = path.join(root, budget.test);
    assert.ok(existsSync(file), `missing query budget test: ${budget.test}`);
    const source = readFileSync(file, 'utf8');
    assert.ok(
      source.includes(budget.operation.split('.').at(-1)),
      `${budget.test} does not mention ${budget.operation}`,
    );
    assert.match(source, /statements|query/i);
  }
});
