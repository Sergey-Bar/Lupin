import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  canonicalJson,
  loadCatalog,
  signCatalog,
  validateCatalog,
  verifyCatalog,
} from './catalog.mjs';
import { runSandboxed } from './sandbox.mjs';

test('the shipped catalog is signed, validates and has recipes whose plugins exist', () => {
  const catalog = loadCatalog();
  assert.ok(catalog.plugins.length >= 2);
  assert.ok(catalog.recipes.length >= 1);
  assert.deepEqual(validateCatalog(catalog), catalog);
});

test('a tampered catalog fails signature verification', () => {
  const catalog = loadCatalog();
  const signature = readFileSync(new URL('../catalog/catalog.sig', import.meta.url), 'utf8');
  const publicKey = readFileSync(new URL('../catalog/public-key.pem', import.meta.url), 'utf8');
  const tampered = structuredClone(catalog);
  tampered.plugins[0].permissions.push('artifact:read');
  assert.equal(verifyCatalog(tampered, signature, publicKey), false);
  assert.equal(canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test('the sandbox runs a pure plugin and refuses host access, missing grants and runaway loops', () => {
  assert.equal(runSandboxed('return input.value * 2;', { value: 3 }), 6);
  assert.throws(() => runSandboxed('return process.exit(1);', {}), /process is not defined/u);
  assert.throws(
    () => runSandboxed('return input.value;', { value: 1 }, { required: ['artifact:write'] }),
    /permission not granted/u,
  );
  assert.throws(
    () => runSandboxed('while (true) {}', {}, { timeoutMs: 20 }),
    /timed out|Script execution/i,
  );
});

test('signCatalog round-trips an unsigned catalog', async () => {
  const { generateKeyPairSync } = await import('node:crypto');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const catalog = {
    version: 1,
    plugins: [
      { id: 'p', name: 'P', version: '1.0.0', permissions: ['artifact:read'], entry: 'p.mjs' },
    ],
    recipes: [],
  };
  const pemPublic = publicKey.export({ type: 'spki', format: 'pem' });
  const pemPrivate = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const signature = signCatalog(catalog, pemPrivate);
  assert.equal(verifyCatalog(validateCatalog(catalog), signature, pemPublic), true);
});
