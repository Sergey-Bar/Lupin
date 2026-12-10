/**
 * The floor ratchet: a coverage floor may go up, never down.
 *
 * `coverage-ratchet.mjs` answers "is the measured coverage still at or above the
 * recorded floor?". It cannot answer "was the recorded floor lowered to make that
 * true?", and that is the more important question — because lowering the floor and
 * lowering the coverage have the same effect on the verdict, and only one of them
 * is a defect.
 *
 * Measured: with `packages/shared-contracts` at 99% statements and its floor edited
 * from `99` to `1`, `pnpm coverage:ratchet` still reported `passed`. The gate was
 * correctly reporting a *true* statement about the wrong number.
 *
 * The only record that survives the pull request is history, so the comparison is
 * against the base commit's `docs/quality/coverage-baseline.json` rather than against a second
 * file in the tree — a second file is editable in the same commit and would be
 * lowered in the same keystroke.
 */
import { execFileSync } from 'node:child_process';

/**
 * Every way a floor can be weakened, as a list of findings.
 *
 * Split per package and per metric because the single-function version of this was 28
 * and the rules are much easier to check against the policy sentence when each is its
 * own function.
 *
 * @param {Record<string, Record<string, unknown>> | null} before
 * @param {Record<string, Record<string, unknown>>} after
 * @param {Record<string, string>} [renamed] old package path to new package path, for a package
 *   that was renamed. The floor moves with it and is compared as itself, exactly as for any
 *   other package; a rename is never an excuse to lower one, and an entry is read only when
 *   the old key has left the baseline.
 * @returns {string[]}
 */
export function loweredFloors(before, after, renamed = {}) {
  // No base to compare against: there is nothing to have lowered, and reporting
  // every floor as lowered on a single-commit clone would be a gate that can never
  // be green. The caller decides whether "no base" is acceptable; this returns
  // nothing, and the caller says so out loud rather than passing quietly.
  if (before === null) return [];
  return Object.entries(before).flatMap(([name, previous]) => {
    // A package that was renamed is compared as itself under its new name. The map is
    // consulted only when the old key is gone, so a stale entry cannot hide a lowering on
    // a package that still exists, and the floor is checked exactly as for any other.
    const successor = after[name] === undefined ? renamed[name] : undefined;
    const current = successor === undefined ? after[name] : after[successor];
    const label = successor === undefined ? name : `${name} (now ${successor})`;
    if (current === undefined) return [removedFinding(name)];
    if (successor !== undefined) return compareRenamed(label, previous, current);
    return compareRenamed(name, previous, current);
  });
}

/**
 * One package's old floor against its current one: the comparison every package takes,
 * renamed or not.
 *
 * @param {string} label the name the finding reports
 * @param {Record<string, unknown>} previous
 * @param {Record<string, unknown>} current
 * @returns {string[]}
 */
function compareRenamed(label, previous, current) {
  if (isUnmeasured(previous) && !isUnmeasured(current)) return [];
  if (!isUnmeasured(previous) && isUnmeasured(current)) return [unmeasuredFinding(label)];
  if (isUnmeasured(previous)) return [];
  return [...loweredMetrics(label, previous, current), ...newMetrics(label, previous, current)];
}

/**
 * @param {Record<string, unknown> | undefined} entry
 * @returns {boolean}
 */
function isUnmeasured(entry) {
  return entry?.status === 'not_configured';
}

/** @param {string} name */
function removedFinding(name) {
  return (
    `${name}: removed from coverage-baseline.json. Deleting a package's floor is a ` +
    'lowering, and a package with tests cannot stop being measured.'
  );
}

/** @param {string} name */
function unmeasuredFinding(name) {
  return (
    `${name}: a measured floor was replaced with {"status":"not_configured"}. That is a ` +
    'removal with a different spelling — nothing now stops the coverage dropping ' +
    'below what it used to be required to reach.'
  );
}

/**
 * Metrics present at the base whose floor is now lower, or no longer a number.
 *
 * @param {string} name
 * @param {Record<string, unknown>} previous
 * @param {Record<string, unknown>} current
 * @returns {string[]}
 */
function loweredMetrics(name, previous, current) {
  /** @type {string[]} */
  const findings = [];
  for (const [metric, floor] of Object.entries(previous)) {
    if (isAnnotation(metric)) continue;
    const now = current[metric];
    if (typeof now !== 'number') {
      findings.push(
        `${name}: the ${metric} floor is no longer a number. A metric that stops being a ` +
          'number stops being a floor.',
      );
      continue;
    }
    if (now < /** @type {number} */ (floor)) {
      findings.push(`${name}: ${metric} floor lowered from ${String(floor)} to ${String(now)}`);
    }
  }
  return findings;
}

/**
 * Metrics with no base floor to compare against.
 *
 * Adding a floor is good. Adding one that no base floor existed for is not comparable,
 * and reporting it is the difference between a visible change and a silent one.
 *
 * @param {string} name
 * @param {Record<string, unknown>} previous
 * @param {Record<string, unknown>} current
 * @returns {string[]}
 */
function newMetrics(name, previous, current) {
  return Object.keys(current)
    .filter((metric) => !isAnnotation(metric) && !(metric in previous))
    .map(
      (metric) =>
        `${name}: the ${metric} floor is new but the metric it guards was previously ` +
        'unmeasured. Adding a floor is good; adding one that is absent from the base is ' +
        'not comparable, so it is reported rather than accepted silently.',
    );
}

/** `status` and `reason` describe a row; they are not metrics. */
/** @param {string} key */
function isAnnotation(key) {
  return key === 'status' || key === 'reason';
}

/**
 * The base commit's baseline, or `null` when there is no base to read.
 *
 * `read` is injected rather than shelling out, so the parsing and the error messages
 * are testable without a repository.
 *
 * @param {{ ref: string | null, read: (ref: string) => string | null }} options
 * @returns {{ baseline: Record<string, Record<string, unknown>> | null, reason: string }}
 */
export function baseBaseline(options) {
  if (options.ref === null) {
    return { baseline: null, reason: 'no base ref was supplied' };
  }
  const source = options.read(options.ref);
  if (source === null) {
    return {
      baseline: null,
      reason: `\`git show ${options.ref}:docs/quality/coverage-baseline.json\` produced nothing, so there is no base to compare against`,
    };
  }
  try {
    const parsed = JSON.parse(source);
    if (typeof parsed !== 'object' || parsed === null) {
      return { baseline: null, reason: `the baseline at ${options.ref} is not a JSON object` };
    }
    return { baseline: parsed, reason: `compared against ${options.ref}` };
  } catch (failure) {
    return {
      baseline: null,
      reason: `the baseline at ${options.ref} is not valid JSON: ${failure instanceof Error ? failure.message : String(failure)}`,
    };
  }
}

/**
 * A default base ref, or `null` when the repository has no history to compare.
 *
 * `COVERAGE_FLOOR_BASE` is what CI sets, explicitly, to the merge base. Locally the
 * parent commit is the honest approximation — a branch that lowered a floor shows the
 * parent still holding the higher one.
 *
 * @param {string} root
 * @returns {{ ref: string | null, source: string }}
 */
export function defaultBaseRef(root) {
  const fromEnv = process.env['COVERAGE_FLOOR_BASE']?.trim();
  if (fromEnv) return { ref: fromEnv, source: 'COVERAGE_FLOOR_BASE' };
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD~1'], {
      cwd: root,
      stdio: 'ignore',
    });
    return { ref: 'HEAD~1', source: 'HEAD~1' };
  } catch {
    return { ref: null, source: 'a single-commit repository' };
  }
}

/**
 * Reads one file out of one commit, or `null`.
 *
 * @param {string} root
 * @param {string} ref
 * @param {string} file
 * @returns {string | null}
 */
export function readFileAtRef(root, ref, file) {
  try {
    return execFileSync('git', ['show', `${ref}:${file}`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

/**
 * Per-file floors (plan 1796021458635 task 1.2).
 *
 * A package aggregate can stay flat while one critical file loses its tests: the file that
 * dropped and a file that gained hide each other. These floors are keyed by repository path
 * and compared against the same package summary, so a regression in a tracked file is a
 * finding even when the package is at or above its own floor.
 *
 * @param {Record<string, Record<string, unknown>>} floors relative file path to metric floors
 * @param {Map<string, Record<string, unknown> | null>} measured the summary entry for
 *   each file, or `null` when the file is not in the package summary
 * @returns {string[]}
 */
export function perFileFindings(floors, measured) {
  /** @type {string[]} */
  const findings = [];
  for (const [file, metricFloors] of Object.entries(floors)) {
    const summary = measured.get(file);
    if (summary === undefined || summary === null) {
      findings.push(
        `${file}: tracked by a per-file floor but not in the coverage summary. A file that ` +
          'was deleted or renamed is a lowering, and a file the report cannot find is not ' +
          'being measured at all.',
      );
      continue;
    }
    for (const [metric, minimum] of Object.entries(metricFloors)) {
      findings.push(...metricFinding(file, metric, minimum, summary));
    }
  }
  return findings;
}

/**
 * One metric of one file, as findings. Split out of `perFileFindings` because the four
 * branches it needs put the loop over the ceiling this repository ratchets at.
 *
 * @param {string} file
 * @param {string} metric
 * @param {unknown} minimum
 * @param {Record<string, unknown>} summary
 * @returns {string[]}
 */
function metricFinding(file, metric, minimum, summary) {
  if (isAnnotation(metric)) return [];
  if (typeof minimum !== 'number') {
    return [
      `${file}: the ${metric} per-file floor is not a number. A metric that stops being a ` +
        'number stops being a floor.',
    ];
  }
  if (minimum === 0) {
    return [
      `${file}: the ${metric} per-file floor is 0, which no measurement can breach. Record ` +
        'the real value; a floor that cannot fail is not a floor.',
    ];
  }
  const actual = /** @type {{ pct?: number } | undefined} */ (summary[metric])?.pct;
  if (typeof actual !== 'number') {
    return [`${file}: ${metric} is missing from the coverage summary`];
  }
  if (actual < minimum) {
    return [
      `${file}: ${metric} ${actual} < ${minimum} (per-file floor; the package aggregate ` +
        'may still be at or above its floor)',
    ];
  }
  return [];
}

/**
 * Every way a per-file floor can be weakened, as a list of findings.
 *
 * @param {{ files?: Record<string, Record<string, unknown>> } | null} before the base
 *   commit's baseline
 * @param {{ files?: Record<string, Record<string, unknown>> }} after the current baseline
 * @returns {string[]}
 */
export function loweredFileFloors(before, after) {
  if (before === null) return [];
  const previous = before.files;
  if (previous === undefined || previous === null || typeof previous !== 'object') return [];
  const current = after.files;
  if (current === undefined || current === null || typeof current !== 'object') {
    return Object.keys(previous).map(removedFileFinding);
  }
  return Object.entries(previous).flatMap(([file, metricFloors]) => {
    const now = current[file];
    if (now === undefined) return [removedFileFinding(file)];
    return compareRenamed(`file ${file}`, metricFloors, now);
  });
}

/** @param {string} file */
function removedFileFinding(file) {
  return (
    `${file}: removed from the per-file coverage floors. Deleting a file's floor is a ` +
    'lowering: a regression in that file would no longer be caught even when the package ' +
    'aggregate stays flat.'
  );
}
