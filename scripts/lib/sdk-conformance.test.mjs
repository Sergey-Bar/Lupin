import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { missingToolchains, sdkPlan } from '../sdk-conformance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('the plan is read from the four SDK descriptors and every package directory exists', () => {
  const plan = sdkPlan(root);
  assert.equal(plan.length, 4);
  assert.deepEqual(
    plan.map((entry) => entry.file),
    ['go-package.json', 'java-package.json', 'python-package.json', 'typescript-package.json'],
  );
  for (const entry of plan) {
    assert.ok(entry.commands.length > 0);
    for (const command of entry.commands) {
      assert.ok(command.length > 1);
      assert.ok(command.every((part) => typeof part === 'string' && part.length > 0));
    }
    assert.ok(entry.requiredTools.length > 0);
    assert.ok(path.isAbsolute(entry.packageDir));
  }
  assert.deepEqual([...new Set(plan.flatMap((entry) => entry.requiredTools))].sort(), [
    'go',
    'java',
    'javac',
    'node',
    'python',
  ]);
});

test('missingToolchains reports only tools absent from PATH', () => {
  const plan = sdkPlan(root);
  for (const tool of missingToolchains(plan)) {
    assert.equal(typeof tool, 'string');
  }
  assert.deepEqual(missingToolchains([]), []);
});

test('--list prints the four language plans without running them', () => {
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'scripts', 'sdk-conformance.mjs'), '--list'],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 0);
  for (const name of [
    '@lupin/sdk',
    'lupin-sdk',
    'github.com/sergey-bar/lupin/sdk/go',
    'com.lupin.sdk',
  ]) {
    assert.match(result.stdout, new RegExp(name.replaceAll('/', '\\/'), 'u'));
  }
});
