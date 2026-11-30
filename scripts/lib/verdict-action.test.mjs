import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

/**
 * The public `lupin verdict` GitHub Action: what a user's workflow relies on, held to the CLI.
 *
 * The action downloads the CLI tarball attached to the release it names, exactly as
 * `actions/check` does. A default version that stopped matching `tools/lupin-cli` would run an
 * older CLI against a newer API; the version is read from both here.
 */
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const action = readFileSync(path.join(ROOT, 'actions', 'verdict', 'action.yml'), 'utf8');
const cli = JSON.parse(readFileSync(path.join(ROOT, 'tools', 'lupin-cli', 'package.json'), 'utf8'));

test('the action runs the CLI release it defaults to, and that release is this CLI', () => {
  const version = /version:[\s\S]*?default: '([^']+)'/u.exec(action)?.[1];
  assert.equal(version, cli.version, 'the default version moves with the CLI');
  assert.match(
    action,
    /releases\/download\/v\$\{LUPIN_VERSION\}\/lupin-cli-\$\{LUPIN_VERSION\}\.tgz/u,
  );
  assert.match(action, /lupin "\$\{args\[@\]\}"/u);
  assert.match(action, /args=\(verdict --branch "\$BRANCH" --commit "\$COMMIT"/u);
  assert.match(action, /--post\)/u);
});

test('the action refuses a version that could inject into the URL', () => {
  assert.match(action, /case "\$LUPIN_VERSION" in\s*\n\s*\*\[!0-9A-Za-z\.-\]\*\)/u);
});

test('the two credentials travel to their own hosts, never into the script text', () => {
  assert.match(action, /LUPIN_TOKEN: \$\{\{ inputs\.token \}\}/u);
  assert.match(action, /GITHUB_TOKEN: \$\{\{ inputs\.github-token \}\}/u);
  assert.doesNotMatch(action, /Bearer \$/, 'no token is written into the script');
});

test('the loopback pattern is the one the CLI holds, and https is the only remote origin', () => {
  assert.match(action, /loopback-pattern:begin/u);
  assert.match(action, /loopback="\^\(localhost\|::1\|127\\\.\$\{octet\}/u);
  assert.match(action, /if \[ "\$scheme" = "https" \]; then exit 0; fi/u);
});
