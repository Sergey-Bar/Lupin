import type {
  BranchVerdict,
  BranchVerdictChangedFile,
  BranchVerdictCheckRun,
  BranchVerdictConclusion,
  BranchVerdictImpact,
  BranchVerdictPolicy,
  BranchVerdictPolicySource,
  BranchVerdictTests,
  BranchVerdictValue,
  ImpactFile,
  ImpactTest,
} from '@lupin/shared-contracts';
import { isTestPath, selectTests } from '@lupin/projects';
import { diffCoverage, type LineCoverageInput } from './diff-coverage.js';
import { fingerprint } from './policy.js';

/**
 * The branch verdict, derived from evidence that already existed separately.
 *
 * The engine is pure: gate result, changed files, the commit's line coverage, the head's test
 * runs and the policy go in; the contract's `BranchVerdict` comes out. It never reads a
 * repository, a database or a clock, so every rule below is a table a test can drive.
 *
 * ## The two claims it refuses to make
 *
 * - **A changed source file with no coverage entry is `unknown`, never `covered`.** A test
 *   named after the file is listed as a named test and nothing more: there is no per-test
 *   attribution in this product, and saying "these tests cover these lines" would be one.
 * - **An `unknown` verdict never becomes a pass.** A pending run, a missing gate, no run on
 *   the head and an unmeasured required file each leave the answer unknown, with a sentence.
 *
 * ## One flakiness authority
 *
 * The allowance is the execution store's `QualityPolicy.maxFlakyRate`, passed in as
 * `maxFlakyRate`. This module declares no default of its own.
 */

export interface BranchVerdictRunCounts {
  runIds: readonly string[];
  total: number;
  failed: number;
  flaky: number;
  unfinished: number;
}

export interface BranchVerdictGateInput {
  verdict: 'passed' | 'failed';
  reasons: readonly string[];
}

export interface BranchVerdictEngineInput {
  projectId: string;
  branch: string;
  commit: string;
  base: string | null;
  policy: BranchVerdictPolicy;
  policySource: BranchVerdictPolicySource;
  changedFiles: readonly BranchVerdictChangedFile[];
  /** The commit's line coverage; `null` when no coverage report named it. */
  coverage: LineCoverageInput | null;
  /** `null` when the gate was not evaluated. */
  gate: BranchVerdictGateInput | null;
  tests: BranchVerdictRunCounts;
  /** The execution store's policy, in percent, 0–100. */
  maxFlakyRate: number;
  /** Every path in the checkout, for named-test selection; empty without a local checkout. */
  trackedFiles: readonly string[];
  pagePath: string;
}

const ACTIVE = new Set(['queued', 'pending', 'claimed', 'running', 'starting', 'pending_run']);

/** The normalised policy's sha256, which a verdict shows beside its source. */
export function branchVerdictPolicyHash(policy: BranchVerdictPolicy): string {
  return fingerprint(policy);
}

/** The page a check's `details_url` and a comment link to. */
export function branchVerdictPagePath(branch: string, commit: string): string {
  return `/dashboard/branches/${encodeURIComponent(branch)}?commit=${encodeURIComponent(commit)}`;
}

const normal = (path: string) => path.replace(/\\/gu, '/').replace(/^\.\//u, '');

/** `docs/**` and `**\/*.md`: `**` crosses directories, `*` does not, `?` is one character. */
export function matchGlob(pattern: string, path: string): boolean {
  const patternParts = normal(pattern).split('/');
  const pathParts = normal(path).split('/');
  // Dynamic programming over segments, so a pattern cannot backtrack catastrophically.
  const memo = new Map<string, boolean>();
  const walk = (patternIndex: number, pathIndex: number): boolean => {
    const key = `${String(patternIndex)}:${String(pathIndex)}`;
    const known = memo.get(key);
    if (known !== undefined) return known;
    let result: boolean;
    if (patternIndex === patternParts.length) {
      result = pathIndex === pathParts.length;
    } else if (patternParts[patternIndex] === '**') {
      result =
        walk(patternIndex + 1, pathIndex) ||
        (pathIndex < pathParts.length && walk(patternIndex, pathIndex + 1));
    } else {
      const segment = patternParts[patternIndex] as string;
      result =
        pathIndex < pathParts.length &&
        segmentMatch(segment, pathParts[pathIndex] as string) &&
        walk(patternIndex + 1, pathIndex + 1);
    }
    memo.set(key, result);
    return result;
  };
  return walk(0, 0);
}

/** Whether the pattern's character at `p` is the value's at `v`, where `?` is any one. */
function literalMatches(pattern: string, p: number, value: string, v: number): boolean {
  return p < pattern.length && (pattern[p] === value[v] || pattern[p] === '?');
}

/** One path segment against one pattern segment: `*` and `?` only. */
function segmentMatch(pattern: string, value: string): boolean {
  let p = 0;
  let v = 0;
  let star = -1;
  let resume = 0;
  while (v < value.length) {
    if (literalMatches(pattern, p, value, v)) {
      p += 1;
      v += 1;
      continue;
    }
    if (p < pattern.length && pattern[p] === '*') {
      star = p;
      resume = v;
      p += 1;
      continue;
    }
    if (star === -1) return false;
    p = star + 1;
    resume += 1;
    v = resume;
  }
  while (p < pattern.length && pattern[p] === '*') p += 1;
  return p === pattern.length;
}

const DOCS = /^(?:docs|documentation)\//u;
const DOC_FILE = /\.mdx?$/u;

/** A path that never needs coverage: removed, a test, documentation, or an ignored glob. */
function notApplicable(file: BranchVerdictChangedFile, path: string, reason: string): ImpactFile {
  return {
    path,
    status: file.status,
    state: 'not_applicable',
    changedExecutableLines: 0,
    coveredLines: 0,
    tests: [],
    reason,
  };
}

function napReason(
  file: BranchVerdictChangedFile,
  path: string,
  ignore: readonly string[],
): string | null {
  if (file.status === 'deleted') return 'The file was deleted, so there is no line to cover.';
  if (isTestPath(path)) return 'A changed test runs itself; it needs no coverage of its own.';
  if (DOCS.test(path) || DOC_FILE.test(path)) return 'Documentation carries no executable line.';
  const ignored = ignore.find((pattern) => matchGlob(pattern, path));
  return ignored === undefined
    ? null
    : `The path matches \`${ignored}\`, which the policy ignores.`;
}

function namedTestsFor(path: string, trackedFiles: readonly string[]): ImpactTest[] {
  if (trackedFiles.length === 0) return [];
  return selectTests([path], trackedFiles).tests.map((test) => ({
    id: test.path,
    path: test.path,
    source: 'named' as const,
  }));
}

function unknownImpact(
  file: BranchVerdictChangedFile,
  path: string,
  tests: ImpactTest[],
  reason: string,
): ImpactFile {
  return {
    path,
    status: file.status,
    state: 'unknown',
    changedExecutableLines: 0,
    coveredLines: 0,
    tests,
    reason,
  };
}

function measuredImpact(
  file: BranchVerdictChangedFile,
  path: string,
  executable: number,
  measured: number,
  tests: ImpactTest[],
): ImpactFile {
  const state: ImpactFile['state'] =
    measured === executable ? 'covered' : measured === 0 ? 'uncovered' : 'partial';
  const lines = `${String(executable)} changed executable line${executable === 1 ? '' : 's'}`;
  const reason =
    state === 'covered'
      ? `All ${lines} ran.`
      : `${String(measured)} of ${lines} ran${state === 'uncovered' ? '; none of them ran' : ''}.`;
  return {
    path,
    status: file.status,
    state,
    changedExecutableLines: executable,
    coveredLines: measured,
    tests,
    reason,
  };
}

/** One changed file's impact, from the commit's own line map. */
function impactOf(
  file: BranchVerdictChangedFile,
  policy: BranchVerdictPolicy,
  coverage: LineCoverageInput | null,
  trackedFiles: readonly string[],
): ImpactFile {
  const path = normal(file.path);
  const nap = napReason(file, path, policy.impact.ignore);
  if (nap !== null) return notApplicable(file, path, nap);
  const named = namedTestsFor(path, trackedFiles);
  if (coverage === null) {
    return unknownImpact(
      file,
      path,
      named,
      "No coverage report named this commit, so this file's changed lines were not measured.",
    );
  }
  const result = diffCoverage(new Map([[path, new Set(file.addedLines ?? [])]]), coverage);
  // A report with no entry for this file measured nothing here. That is unknown, whatever a
  // test is named after the file: a name is not coverage.
  if (result.unmeasuredFiles.length > 0) {
    return unknownImpact(
      file,
      path,
      named,
      'The coverage report has no entry for this file, so its changed lines were not measured.',
    );
  }
  if (result.executable === 0) {
    return notApplicable(
      file,
      path,
      'The change adds no executable line, so there is nothing to measure.',
    );
  }
  const measured =
    result.executable - result.uncovered.reduce((sum, entry) => sum + entry.lines.length, 0);
  return measuredImpact(file, path, result.executable, measured, named);
}
function impactSummary(
  files: readonly ImpactFile[],
  policy: BranchVerdictPolicy,
): BranchVerdictImpact {
  return {
    required: policy.impact.mode === 'enforce',
    files: [...files].sort((left, right) => left.path.localeCompare(right.path)),
    uncovered: files.filter((file) => file.state === 'uncovered' || file.state === 'partial')
      .length,
    unknown: files.filter((file) => file.state === 'unknown').length,
    ignored: files.filter((file) => file.state === 'not_applicable').length,
  };
}

function gateFailures(gate: BranchVerdictEngineInput['gate']): string[] {
  if (gate === null || gate.verdict !== 'failed') return [];
  return gate.reasons.length > 0
    ? [...gate.reasons]
    : ['The repository gate failed on this branch.'];
}

function testFailures(tests: BranchVerdictTests): string[] {
  if (tests.failed === 0) return [];
  const shown = tests.runIds.length === 0 ? '' : ` (runs: ${tests.runIds.slice(0, 3).join(', ')})`;
  return [
    `${String(tests.failed)} failing test${tests.failed === 1 ? '' : 's'} on this commit${shown}.`,
  ];
}

function flakyFailures(tests: BranchVerdictTests, maxFlakyRate: number): string[] {
  if (tests.flakyRate <= maxFlakyRate) return [];
  return [
    `Flaky rate ${tests.flakyRate.toFixed(1)}% of ${String(tests.total)} test${
      tests.total === 1 ? '' : 's'
    }; the policy allows ${String(maxFlakyRate)}%.`,
  ];
}

function failedReasons(
  gate: BranchVerdictEngineInput['gate'],
  tests: BranchVerdictTests,
  maxFlakyRate: number,
): string[] {
  return [...gateFailures(gate), ...testFailures(tests), ...flakyFailures(tests, maxFlakyRate)];
}

function pendingReason(tests: BranchVerdictRunCounts): string | null {
  if (tests.unfinished > 0) {
    return `${String(tests.unfinished)} test run${
      tests.unfinished === 1 ? '' : 's'
    } on this commit ${tests.unfinished === 1 ? 'has' : 'have'} not finished, so the result is not final.`;
  }
  if (tests.runIds.length > 0) return null;
  return 'No test run is recorded for this commit, so its tests were not checked. Upload a report for this head.';
}

function missingGateReason(gate: BranchVerdictEngineInput['gate']): string | null {
  return gate === null
    ? 'The repository gate has no result for this commit, so the branch was not judged.'
    : null;
}

function unknownImpactReason(impact: BranchVerdictImpact): string | null {
  if (!impact.required || impact.unknown === 0) return null;
  const paths = impact.files
    .filter((file) => file.state === 'unknown')
    .slice(0, 3)
    .map((file) => file.path);
  const more =
    impact.unknown > paths.length ? `, and ${String(impact.unknown - paths.length)} more` : '';
  return `${String(impact.unknown)} changed source file${impact.unknown === 1 ? '' : 's'} ${
    impact.unknown === 1 ? 'has' : 'have'
  } no measured coverage: ${paths.join(', ')}${more}.`;
}

function unknownReasons(input: BranchVerdictEngineInput, impact: BranchVerdictImpact): string[] {
  return [
    pendingReason(input.tests),
    missingGateReason(input.gate),
    unknownImpactReason(impact),
  ].filter((reason): reason is string => reason !== null);
}
function notConfiguredReasons(policy: BranchVerdictPolicy): string[] {
  if (!policy.enabled) {
    return [
      'The branch verdict is not configured. Add `health.branchVerdict.enabled: true` to lupin.config.json to enforce it.',
    ];
  }
  return [
    'The branch verdict is enabled but no policy could be read from lupin.config.json. Check the `health.branchVerdict` block.',
  ];
}

export function evaluateBranchVerdict(input: BranchVerdictEngineInput): BranchVerdict {
  const impact = impactSummary(
    input.changedFiles.map((file) =>
      impactOf(file, input.policy, input.coverage, input.trackedFiles),
    ),
    input.policy,
  );
  const flakyRate = input.tests.total === 0 ? 0 : (input.tests.flaky / input.tests.total) * 100;
  const tests: BranchVerdictTests = {
    runIds: [...input.tests.runIds],
    total: input.tests.total,
    failed: input.tests.failed,
    flaky: input.tests.flaky,
    flakyRate,
    unfinished: input.tests.unfinished,
  };
  const gate = input.gate;
  let verdict: BranchVerdictValue;
  let reasons: string[];
  if (!input.policy.enabled) {
    verdict = 'not_configured';
    reasons = notConfiguredReasons(input.policy);
  } else {
    const failed = failedReasons(gate, tests, input.maxFlakyRate);
    const unknown = unknownReasons(input, impact);
    if (failed.length > 0) {
      verdict = 'failed';
      reasons = [...failed, ...unknown];
    } else if (unknown.length > 0) {
      verdict = 'unknown';
      reasons = unknown;
    } else {
      verdict = 'passed';
      reasons = [];
    }
  }
  // Pending is only meaningful on an unknown answer: a failure is already decided, and a
  // disabled install is not waiting for anything.
  const pending = verdict === 'unknown' && input.tests.unfinished > 0;
  return {
    version: 'branch-verdict/1',
    projectId: input.projectId,
    branch: input.branch,
    commit: input.commit,
    base: input.base,
    verdict,
    pending,
    policy: {
      source: input.policySource,
      enabled: input.policy.enabled,
      valid: true,
      hash: branchVerdictPolicyHash(input.policy),
    },
    gate:
      gate === null
        ? { verdict: null, reasons: [] }
        : { verdict: gate.verdict, reasons: [...gate.reasons] },
    tests,
    impact,
    reasons,
    evidence: { pagePath: input.pagePath, runIds: [...input.tests.runIds] },
    github: { checkRun: null, comment: null },
  };
}

/**
 * The GitHub check's conclusion.
 *
 * `unknown` fails only when the policy says an unmeasured file blocks: `blockOnUnknown` is
 * the switch a team flips while it teaches its coverage upload to name every commit. A
 * not-configured install is neutral, so the check never reddens a pull request on day one.
 */
export function branchVerdictConclusion(
  verdict: BranchVerdict,
  policy: BranchVerdictPolicy,
): BranchVerdictConclusion {
  if (verdict.verdict === 'passed') return 'success';
  if (verdict.verdict === 'failed') return 'failure';
  if (verdict.verdict === 'not_configured') return 'neutral';
  return policy.enabled && policy.impact.blockOnUnknown ? 'failure' : 'neutral';
}

/** The check name: one per project in a monorepo, `Lupin: <project>`. */
export function branchVerdictCheckName(projectName: string): string {
  return `Lupin: ${projectName}`.slice(0, 200);
}

export interface BranchVerdictCheck {
  checkRun: BranchVerdictCheckRun;
  annotations: Array<{
    path: string;
    start_line: number;
    end_line: number;
    annotation_level: 'notice' | 'warning' | 'failure';
    title: string;
    message: string;
  }>;
}

/** GitHub accepts at most 50 annotations per request. */
export const MAX_BRANCH_VERDICT_ANNOTATIONS = 50;

/**
 * The check run's body inputs: uncovered and unknown changed files, and failing tests.
 * A failing test is annotated at line 1 of its file, the only location its identity carries.
 */
export function branchVerdictCheck(
  verdict: BranchVerdict,
  projectName: string,
  detailsUrl: string | null,
): BranchVerdictCheck {
  const annotations: BranchVerdictCheck['annotations'] = verdict.impact.files
    .filter(
      (file) => file.state === 'unknown' || file.state === 'uncovered' || file.state === 'partial',
    )
    .map((file) => ({
      path: file.path,
      start_line: 1,
      end_line: 1,
      annotation_level:
        file.state === 'unknown'
          ? ('failure' as const)
          : file.state === 'partial'
            ? ('warning' as const)
            : ('notice' as const),
      title:
        file.state === 'unknown'
          ? 'Coverage not measured'
          : file.state === 'partial'
            ? 'Partly covered'
            : 'Not covered',
      message: file.reason.slice(0, 600),
    }));
  return {
    checkRun: {
      name: branchVerdictCheckName(projectName),
      // The service has already decided this with the policy; the renderer states it.
      conclusion: verdict.github.checkRun?.conclusion ?? 'neutral',
      detailsUrl,
    },
    annotations: annotations.slice(0, MAX_BRANCH_VERDICT_ANNOTATIONS),
  };
}

export interface BranchVerdictAggregate {
  verdict: BranchVerdictValue;
  reason: string;
}

/**
 * Monorepo aggregate: `passed` only when every enabled project passed, `failed` if any failed,
 * `unknown` when none failed and one is unknown. Order-independent by construction.
 */
function noEnabledPolicy(): BranchVerdictAggregate {
  return {
    verdict: 'not_configured',
    reason:
      'No enabled project has a branch verdict policy. Add `health.branchVerdict` to lupin.config.json.',
  };
}

/** A checked-in block that did not parse is not "off": the aggregate must not pass over it. */
function brokenPolicy(verdicts: readonly BranchVerdict[]): BranchVerdictAggregate | null {
  const broken = verdicts.filter((verdict) => !verdict.policy.valid);
  if (broken.length === 0) return null;
  return {
    verdict: 'not_configured',
    reason: `${String(broken.length)} project${
      broken.length === 1 ? ' has' : 's have'
    } a branch verdict policy that could not be read.`,
  };
}

export function aggregateBranchVerdicts(
  verdicts: readonly BranchVerdict[],
): BranchVerdictAggregate {
  const enabled = verdicts.filter((verdict) => verdict.policy.enabled);
  if (enabled.length === 0) return noEnabledPolicy();
  const broken = brokenPolicy(verdicts);
  if (broken !== null) return broken;
  const failed = enabled.filter((verdict) => verdict.verdict === 'failed');
  if (failed.length > 0) {
    return {
      verdict: 'failed',
      reason: `${String(failed.length)} of ${String(enabled.length)} project${
        enabled.length === 1 ? '' : 's'
      } failed.`,
    };
  }
  const missing = enabled.filter(
    (verdict) => verdict.verdict === 'unknown' || verdict.verdict === 'not_configured',
  );
  if (missing.length > 0) {
    return {
      verdict: 'unknown',
      reason: `${String(missing.length)} of ${String(enabled.length)} project${
        enabled.length === 1 ? '' : 's'
      } ${missing.length === 1 ? 'has' : 'have'} no final answer.`,
    };
  }
  return {
    verdict: 'passed',
    reason: `Every enabled project passed (${String(enabled.length)}).`,
  };
}
/** Whether a run state is one that has not reached a terminal phase. */
export function isActiveRunState(status: string): boolean {
  return ACTIVE.has(status.toLowerCase());
}
