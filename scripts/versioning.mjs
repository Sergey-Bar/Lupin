#!/usr/bin/env node
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Set the release version in the root manifest and every workspace package.
 *
 * The plan asked for this command, and doing it by hand is how one package keeps last
 * release's number: a private package whose version disagrees with the root is still
 * published beside it in the bundle, and nothing reads its version until a release note is
 * wrong. The script is the one place the set is enumerated.
 *
 * `pnpm-lock.yaml` records workspace packages as `link:` importers with no version, so there
 * is nothing in it to rewrite.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @typedef {{ manifest: string }} PackageEntry
 */

/**
 * @param {string} directory
 * @returns {PackageEntry[]}
 */
function packagesUnder(directory) {
  /** @type {PackageEntry[]} */
  const found = [];
  /** @param {string} current */
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules') continue;
      const full = path.join(current, entry.name);
      if (statSync(full).isDirectory()) walk(full);
    }
    const manifest = path.join(current, 'package.json');
    try {
      const parsed = JSON.parse(readFileSync(manifest, 'utf8'));
      if (typeof parsed === 'object' && parsed !== null && typeof parsed.name === 'string') {
        found.push({ manifest });
      }
    } catch {
      // Not a package directory.
    }
  };
  walk(directory);
  return found;
}

const args = process.argv.slice(2);
const index = args.indexOf('--set');
const next = index === -1 ? undefined : args[index + 1];
const parts = (next ?? '').split('.');
/** @param {string} part */
const numeric = (part) =>
  part !== '' && [...part].every((character) => character >= '0' && character <= '9');
if (next === undefined || parts.length !== 3 || !parts.every(numeric)) {
  console.error('usage: node scripts/versioning.mjs --set <semver>');
  process.exit(2);
}

const targets = [
  { manifest: path.join(root, 'package.json') },
  ...packagesUnder(path.join(root, 'packages')),
  ...packagesUnder(path.join(root, 'apps')),
  ...packagesUnder(path.join(root, 'tools')),
];

let changed = 0;
for (const target of targets) {
  const raw = readFileSync(target.manifest, 'utf8');
  // A one-line replacement keeps the file's formatting; JSON.parse/stringify would rewrite
  // every array and object in the manifest.
  const replaced = raw.replace(/"version":\s*"[^"]*"/u, `"version": ${JSON.stringify(next)}`);
  if (replaced !== raw) {
    writeFileSync(target.manifest, replaced);
    changed += 1;
  }
}
console.log(`versioning: set ${next} in ${String(changed)} manifest(s)`);
