#!/usr/bin/env node
/**
 * Audit `docs/quality/tool-matrix.md` against the recipe catalogue this install carries.
 *
 *   node scripts/tool-matrix-audit.mjs           advisory: print every gap, exit 0
 *   node scripts/tool-matrix-audit.mjs --strict  release gate: exit 1 on any gap
 *
 * The plan's Phase 7 item is the strict form. Advisory exists because the matrix is a target
 * before it is a capability, and a gate that is red for every unlanded row until Phase 3
 * finishes is a gate people learn to ignore.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { auditToolMatrix, declaredCounts, isRecipeRow } from './lib/tool-matrix-audit.mjs';

const root = path.resolve(import.meta.dirname, '..');
const strict = process.argv.includes('--strict');
const matrixPath = path.join(root, 'docs', 'quality', 'tool-matrix.md');
const recordingsPath = path.join(root, 'docs', 'quality', 'recipe-recordings');

const matrix = readFileSync(matrixPath, 'utf8');
const recordings = loadRecordings(recordingsPath);
const cataloguePath = path.join(root, 'packages', 'shared-contracts', 'dist', 'index.js');
if (!existsSync(cataloguePath)) {
  console.error('packages/shared-contracts/dist is missing; run `pnpm build` first.');
  process.exit(2);
}

const catalogue = await import(pathToFileURL(cataloguePath).href);
const rows = catalogue.TOOL_RECIPES;
const recipes = Array.isArray(rows) ? rows.filter(isRecipeRow) : [];
if (recipes.length === 0) {
  console.error('The recipe catalog exported no rows; the audit measured nothing.');
  process.exit(2);
}

const required = declaredCounts(matrix);
const { findings, counts } = auditToolMatrix({
  markdown: matrix,
  recipes,
  recordings,
  exists: (relative) => existsSync(path.join(root, relative)),
  ...(required === undefined ? {} : { required }),
});

console.log(
  `Tool matrix: ${String(counts.rows)} rows; ${String(counts.execute)} execute, ` +
    `${String(counts.ingest)} ingest, ${String(counts.deferred)} deferred target(s).`,
);
if (required !== undefined) {
  console.log(
    `Declared: ${String(required.execute)} execute, ${String(required.ingest)} ingest, ` +
      `${String(required.deferred)} deferred.`,
  );
}

for (const finding of findings) console.log(`- [${finding.kind}] ${finding.message}`);
if (findings.length === 0) {
  console.log('Every target level has the recipe and evidence it names.');
  process.exit(0);
}

console.log(`${String(findings.length)} gap(s) between the matrix and the install.`);
if (strict) {
  console.error('The matrix is not yet the capability it declares.');
  process.exit(1);
}

/**
 * The recordings, keyed by recipe id. A missing directory is an install with no evidence, and
 * every execute row then reports `no-recording`; an unreadable file is a measurement failure,
 * not an empty recording, so it exits non-zero rather than being skipped.
 * @param {string} directory
 */
function loadRecordings(directory) {
  /** @type {Record<string, unknown>} */
  const recordings = {};
  if (!existsSync(directory)) return recordings;
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.json'))) {
    try {
      recordings[file.slice(0, -'.json'.length)] = JSON.parse(
        readFileSync(path.join(directory, file), 'utf8'),
      );
    } catch (error) {
      console.error(`Could not read recipe recording ${file}: ${String(error)}`);
      process.exit(2);
    }
  }
  return recordings;
}
