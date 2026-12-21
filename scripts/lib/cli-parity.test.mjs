import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildCliParity, cliCommands } from '../cli-parity.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('the command table is read from cli.ts, including a quoted name', () => {
  const commands = cliCommands(
    "const COMMANDS = {\n  results,\n  'diff-guard': diffGuard,\n  // a comment\n  proof,\n};\n",
  );
  assert.deepEqual(commands, ['diff-guard', 'proof', 'results']);
});

test('a route with neither a CLI command nor an existing CI test is a gap', () => {
  const commands = cliCommands(readFileSync(path.join(root, 'tools/lupin-cli/src/cli.ts'), 'utf8'));
  const matrix = buildCliParity(
    root,
    {
      routes: [
        {
          method: 'GET',
          path: '/api/v1/not-routed-anywhere',
          access: 'viewer',
          evidenceTest: null,
        },
        { method: 'GET', path: '/api/v1/health', access: 'open', evidenceTest: null },
      ],
    },
    commands,
  );
  assert.equal(matrix.summary.routes, 2);
  assert.ok(matrix.gaps.some((gap) => gap.includes('/api/v1/not-routed-anywhere')));
  assert.ok(matrix.summary.gaps >= 1);
});

test('the committed matrix names a command the CLI does not define as an error', () => {
  assert.throws(() => buildCliParity(root, { routes: [] }, []), /unknown command/u);
});

test('the committed matrix has no gaps and is in step with the committed files', () => {
  const authz = JSON.parse(readFileSync(path.join(root, 'docs/quality/authz-matrix.json'), 'utf8'));
  const commands = cliCommands(readFileSync(path.join(root, 'tools/lupin-cli/src/cli.ts'), 'utf8'));
  const matrix = buildCliParity(root, authz, commands);
  assert.equal(matrix.summary.gaps, 0);
  assert.equal(matrix.summary.routes, authz.routes.length);
  const committed = JSON.parse(
    readFileSync(path.join(root, 'docs/quality/cli-parity.json'), 'utf8'),
  );
  assert.deepEqual(committed, matrix);
});
