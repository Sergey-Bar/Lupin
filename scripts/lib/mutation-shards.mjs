/**
 * Pure helpers for splitting an application's mutation run by source file and merging
 * the shard reports back into one Stryker report. `scripts/mutation.mjs` owns the
 * filesystem and child process; this module stays importable from `node:test`.
 */

/**
 * @param {string[]} args
 * @returns {{ shard: { index: number, count: number } | null, rest: string[] }}
 */
export function parseShardArguments(args) {
  /** @type {{ index: number, count: number } | null} */
  let shard = null;
  const rest = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--shard') {
      const value = args[index + 1];
      if (value === undefined) throw new Error('--shard needs a value like 1/8');
      shard = parseShardValue(value);
      index += 1;
    } else if (arg.startsWith('--shard=')) {
      shard = parseShardValue(arg.slice('--shard='.length));
    } else {
      rest.push(arg);
    }
  }
  return { shard, rest };
}

/**
 * @param {string} value
 * @returns {{ index: number, count: number }}
 */
export function parseShardValue(value) {
  const match = /^(\d+)\/(\d+)$/u.exec(value.trim());
  if (match === null) throw new Error(`invalid shard "${value}"; expected <index>/<count>`);
  const index = Number(match[1]);
  const count = Number(match[2]);
  if (!Number.isInteger(count) || count < 1 || index < 1 || index > count) {
    throw new Error(`invalid shard "${value}"; index must be between 1 and count`);
  }
  return { index, count };
}

/**
 * Deterministic round-robin over the sorted source files. With the measured per-file
 * mutant counts the workflow uses a balanced manifest; this is the fallback when no
 * manifest is supplied.
 *
 * @param {string[]} files
 * @param {{ index: number, count: number }} shard
 * @returns {string[]}
 */
export function shardFiles(files, shard) {
  if (!Number.isInteger(shard.count) || shard.count < 1)
    throw new Error('shard count must be >= 1');
  if (!Number.isInteger(shard.index) || shard.index < 1 || shard.index > shard.count) {
    throw new Error('shard index must be between 1 and count');
  }
  const sorted = [...files].sort((left, right) => left.localeCompare(right));
  return sorted.filter((_, position) => position % shard.count === shard.index - 1);
}

/**
 * @param {unknown} report
 * @returns {Record<string, unknown>}
 */
function filesOf(report) {
  if (typeof report !== 'object' || report === null) {
    throw new Error('not a mutation report: expected a JSON object');
  }
  const files = /** @type {{ files?: unknown }} */ (report).files;
  if (typeof files !== 'object' || files === null || Array.isArray(files)) {
    throw new Error('not a mutation report: expected a files object');
  }
  return /** @type {Record<string, unknown>} */ (files);
}

/**
 * @param {Record<string, unknown>} target
 * @param {unknown} report
 * @returns {void}
 */
function mergeReportFiles(target, report) {
  for (const [file, mutantFile] of Object.entries(filesOf(report))) {
    if (file in target) {
      throw new Error(`shard mutation reports overlap on ${file}`);
    }
    target[file] = mutantFile;
  }
}

/**
 * @param {unknown} report
 * @returns {{ schemaVersion: string, thresholds?: unknown, projectRoot: string }}
 */
function metadataOf(report) {
  const record = /** @type {Record<string, unknown>} */ (report);
  return {
    schemaVersion: typeof record['schemaVersion'] === 'string' ? record['schemaVersion'] : '1.0',
    ...(record['thresholds'] === undefined ? {} : { thresholds: record['thresholds'] }),
    projectRoot: typeof record['projectRoot'] === 'string' ? record['projectRoot'] : '',
  };
}

/**
 * Merge shard reports whose file maps must be disjoint. Overlap is refused rather than
 * resolved: two shards mutating one file means one of them would silently overwrite the
 * other's mutants and the aggregate score would lie.
 *
 * @param {unknown[]} reports
 * @returns {{ schemaVersion: string, thresholds?: unknown, projectRoot: string, files: Record<string, unknown> }}
 */
export function mergeMutationReports(reports) {
  if (reports.length === 0) throw new Error('no shard mutation reports to merge');
  /** @type {Record<string, unknown>} */
  const files = {};
  for (const report of reports) mergeReportFiles(files, report);
  if (Object.keys(files).length === 0) {
    throw new Error('the merged mutation report holds no files');
  }
  return { ...metadataOf(reports[0]), files };
}
