#!/usr/bin/env node
/**
 * Merge the per-shard Stryker reports of an application into the one report path the
 * mutation ratchet reads.
 *
 *   node scripts/mutation-merge.mjs [apps/api] [--dir reports/mutation/shards]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mutationScore } from './lib/mutation-ratchet.mjs';
import { mergeMutationReports } from './lib/mutation-shards.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let target = 'apps/api';
let shardDir = 'reports/mutation/shards';
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index] ?? '';
  if (arg === '--dir') {
    const value = args[index + 1];
    if (value === undefined) throw new Error('--dir needs a path');
    shardDir = value;
    index += 1;
  } else if (!arg.startsWith('--')) {
    target = arg;
  } else {
    throw new Error(`unknown argument: ${arg}`);
  }
}

const packageRoot = path.join(root, target);
const directory = path.resolve(packageRoot, shardDir);
if (!existsSync(directory)) {
  console.error(`No shard reports directory: ${path.relative(root, directory)}`);
  process.exit(1);
}
const shardFiles = readdirSync(directory)
  .filter((name) => name.endsWith('.json'))
  .sort();
if (shardFiles.length === 0) {
  console.error(`No shard reports in ${path.relative(root, directory)}`);
  process.exit(1);
}
const reports = shardFiles.map((name) => {
  try {
    return JSON.parse(readFileSync(path.join(directory, name), 'utf8'));
  } catch (failure) {
    console.error(
      `Could not read shard report ${name}: ${failure instanceof Error ? failure.message : String(failure)}`,
    );
    process.exit(1);
  }
});
let merged;
try {
  merged = mergeMutationReports(reports);
} catch (failure) {
  console.error(failure instanceof Error ? failure.message : String(failure));
  process.exit(1);
}
const outputDir = path.join(packageRoot, 'reports', 'mutation');
mkdirSync(outputDir, { recursive: true });
const output = path.join(outputDir, 'mutation.json');
writeFileSync(output, `${JSON.stringify(merged, null, 2)}\n`);
let summary;
try {
  summary = mutationScore(merged);
} catch {
  summary = null;
}
console.log(
  `Merged ${String(shardFiles.length)} shard report(s) into ${path.relative(root, output)}` +
    (summary === null
      ? ''
      : `: score ${String(summary.score)}% (${String(summary.killed)} killed, ${String(summary.survived)} survived)`),
);
