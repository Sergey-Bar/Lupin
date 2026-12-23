// Release truth: the root version, the manifests, the actions, the changelog and the links
// a user copies must all name the same release. Drift here is a user following a dead URL.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = manifest.version;

/** @param {string} dir @returns {string[]} */
function packageManifests(dir) {
  const found = [];
  for (const entry of readdirSync(path.join(ROOT, dir))) {
    if (['node_modules', 'dist', 'coverage', '.turbo', 'var', 'target'].includes(entry)) continue;
    const rel = path.join(dir, entry);
    if (statSync(path.join(ROOT, rel)).isDirectory()) found.push(...packageManifests(rel));
    else if (entry === 'package.json') found.push(rel.replaceAll('\\', '/'));
  }
  return found;
}

/**
 * The default value of the `version` input in a composite action.
 *
 * @param {string} file
 */
function actionDefaultVersion(file) {
  const lines = readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/u);
  const start = lines.findIndex((line) => /^\s{2}version:\s*$/u.test(line));
  assert.notEqual(start, -1, `${file} has a version input`);
  for (const line of lines.slice(start + 1)) {
    const match = /^\s{4}default:\s*'([^']+)'/u.exec(line);
    if (match) return match[1];
    if (/^\s{2}\S/u.test(line)) break;
  }
  assert.fail(`${file} version input has no default`);
}

/**
 * The release versions named by download URLs and action refs in a document.
 *
 * @param {string} file
 */
function namedVersions(file) {
  const text = readFileSync(path.join(ROOT, file), 'utf8');
  const found = [];
  for (const match of text.matchAll(/releases\/download\/v(\d+\.\d+\.\d+)\//gu)) {
    found.push(match[1]);
  }
  for (const match of text.matchAll(/actions\/(?:check|verdict)@v(\d+\.\d+\.\d+)/gu)) {
    found.push(match[1]);
  }
  return found;
}

test('the root version has a changelog section with notes', () => {
  assert.match(version, /^\d+\.\d+\.\d+$/u);
  const changelog = readFileSync(path.join(ROOT, 'docs/CHANGELOG.md'), 'utf8');
  const heading = new RegExp(`^## ${version.replaceAll('.', '\\.')}(?:\\s|$)`, 'mu');
  const match = heading.exec(changelog);
  assert.ok(match, `docs/CHANGELOG.md has a ## ${version} section`);
  const rest = changelog.slice(match.index + match[0].length);
  const end = rest.search(/\n## /u);
  const body = (end === -1 ? rest : rest.slice(0, end)).trim();
  assert.ok(body.length > 20, `the ${version} section carries release notes`);
});

test('every workspace package under apps, packages and tools carries the release version', () => {
  const files = [
    'package.json',
    ...['apps', 'packages', 'tools'].flatMap((dir) => packageManifests(dir)),
  ];
  for (const file of files) {
    const other = JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
    assert.equal(other.version, version, `${file} version`);
  }
});

test('the GitHub actions default to the release version this tree packs', () => {
  for (const file of ['actions/check/action.yml', 'actions/verdict/action.yml']) {
    assert.equal(actionDefaultVersion(file), version, `${file} default version`);
  }
  const cli = JSON.parse(readFileSync(path.join(ROOT, 'tools/lupin-cli/package.json'), 'utf8'));
  const reporter = JSON.parse(
    readFileSync(path.join(ROOT, 'packages/reporter/package.json'), 'utf8'),
  );
  assert.equal(cli.version, version, 'CLI package version');
  assert.equal(reporter.version, version, 'Playwright reporter package version');
});

test('README and the current guide pages point at the release version, not an old tag', () => {
  const guides = readdirSync(path.join(ROOT, 'site/guide'))
    .filter((name) => name.endsWith('.md') && !name.startsWith('upgrade-'))
    .map((name) => `site/guide/${name}`);
  const files = [
    'README.md',
    'actions/verdict/README.md',
    'site/guide/first-verdict.md',
    ...guides,
  ];
  for (const file of new Set(files)) {
    const versions = namedVersions(file);
    if (['README.md', 'actions/verdict/README.md', 'site/guide/first-verdict.md'].includes(file)) {
      assert.ok(versions.length > 0, `${file} carries a release reference`);
    }
    for (const named of versions) {
      assert.equal(named, version, `${file} names v${named}, expected v${version}`);
    }
  }
});
