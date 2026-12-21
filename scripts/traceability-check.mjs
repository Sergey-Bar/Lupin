#!/usr/bin/env node

/**
 * Traceability completeness gate (QA OS T3).
 *
 * Reads the matrix `GET /api/v1/traceability` returns (or an export of it) and exits non-zero
 * when any requirement is unproven. In CI, fetch the matrix for the installation and pipe it
 * through --file; in a test, point --file at a fixture.
 */

import { readFileSync } from 'node:fs';
import { assessTraceability, formatTraceabilityReport } from './lib/traceability-gate.mjs';

/** @param {string[]} argv */
function parseArgs(argv) {
  let file = '';
  let json = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg === '--file') {
      file = argv[index + 1] ?? '';
      index += 1;
      continue;
    }
    if (arg.startsWith('--file=')) {
      file = arg.slice('--file='.length);
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  if (file === '') throw new Error('Pass --file <traceability.json>');
  return { file, json };
}

/** @param {string} path */
function readInput(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(
      `Could not read traceability JSON from ${path}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

const args = parseArgs(process.argv.slice(2));
const result = assessTraceability(readInput(args.file));
if (args.json) console.log(JSON.stringify(result, null, 2));
else console.log(formatTraceabilityReport(result));
process.exitCode = result.ok ? 0 : 1;
