import { createHash } from 'node:crypto';
import {
  MAX_TEST_HYGIENE_FILE_BYTES,
  MAX_TEST_HYGIENE_FILES,
  type CanonicalFinding,
  type FindingKind,
  type FindingSeverity,
  type HealthDimension,
} from '@lupin/shared-contracts';

/**
 * Whole-tree test hygiene: the anti-patterns that make a green suite untrustworthy.
 *
 * ## Why this exists beside `diff-guard` and `hollow`
 *
 * `lupin diff-guard` judges **a change** and cannot see a `.only` that landed before the
 * branch. `packages/projects/src/score/hollow.ts` classifies hollow tests from **runtime**
 * producer data and cannot see a test that never runs, a committed `.only`, or a `|| true` in
 * a workflow. This scanner reads the tree itself, which is the gap both leave.
 *
 * ## Pure, and deliberately quiet
 *
 * File contents in, findings out; nothing is read, fetched or executed. Every rule matches
 * code with its strings and comments removed, so `it.skip(` inside a string is not a skip and
 * `debugger` in a comment is not a pause. Heuristic rules are off by default and capped at
 * `low`, so a guess can never gate or outrank a proven defect.
 *
 * ## A finding carries no source text
 *
 * The message is a generic sentence, and the fingerprint hashes rule, path and the normalised
 * match. No line of source is copied into a finding, so a test file holding a credential can
 * never publish it through the findings table.
 */

export const TEST_HYGIENE_TOOL = 'lupin-test-hygiene';

/**
 * Where test source and CI configuration live, as repository-relative globs. `**` is any
 * number of directories (including none) and `*` is within one segment. Matching is
 * case-insensitive because the same repository is checked out on case-insensitive hosts.
 *
 * **One list, held twice on purpose.** `tools/lupin-cli` ships with no dependency and cannot
 * import this module; `units.test.ts` proves the two lists and limits agree.
 */
export const TEST_HYGIENE_PATHS: readonly string[] = Object.freeze([
  '**/*.test.*',
  '**/*.spec.*',
  '**/*.cy.*',
  '**/*_test.*',
  '**/test_*.py',
  '**/*Test.java',
  '**/*Tests.java',
  '**/*IT.java',
  '**/*Test.kt',
  '**/*Tests.kt',
  '**/*Test.cs',
  '**/*Tests.cs',
  '**/*Test.scala',
  '**/conftest.py',
  '**/__tests__/**',
  '**/test/**',
  '**/tests/**',
  '**/spec/**',
  '**/specs/**',
  '**/e2e/**',
  '.github/workflows/*.yml',
  '.github/workflows/*.yaml',
  '.github/actions/*/action.yml',
  '.github/actions/*/action.yaml',
  '.circleci/**',
  '**/.gitlab-ci.yml',
  '**/Jenkinsfile',
  '**/azure-pipelines.yml',
  '**/azure-pipelines.yaml',
  '**/bitbucket-pipelines.yml',
  '**/bitbucket-pipelines.yaml',
  '**/.travis.yml',
  '**/.travis.yaml',
]);

const TEST_PATH_PATTERNS = TEST_HYGIENE_PATHS.filter((pattern) => !isCiPattern(pattern));
const CI_PATH_PATTERNS = TEST_HYGIENE_PATHS.filter(isCiPattern);

function isCiPattern(pattern: string): boolean {
  return (
    pattern.includes('.github/workflows/') ||
    pattern.includes('.github/actions/') ||
    pattern.includes('.circleci/') ||
    pattern.includes('.gitlab-ci') ||
    pattern.includes('Jenkinsfile') ||
    pattern.includes('azure-pipelines') ||
    pattern.includes('bitbucket-pipelines') ||
    pattern.includes('.travis')
  );
}

const TEST_SEGMENTS = TEST_PATH_PATTERNS.map((pattern) => pattern.toLowerCase().split('/'));
const CI_SEGMENTS = CI_PATH_PATTERNS.map((pattern) => pattern.toLowerCase().split('/'));

function normalisePath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/^(?:\.\/)+/u, '');
}

function segmentMatches(pattern: string, segment: string): boolean {
  let p = 0;
  let s = 0;
  let star = -1;
  let mark = 0;
  while (s < segment.length) {
    if (p < pattern.length && pattern[p] === segment[s]) {
      p += 1;
      s += 1;
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p;
      p += 1;
      mark = s;
    } else if (star >= 0) {
      p = star + 1;
      mark += 1;
      s = mark;
    } else {
      return false;
    }
  }
  while (p < pattern.length && pattern[p] === '*') p += 1;
  return p === pattern.length;
}

function globMatches(
  pattern: readonly string[],
  i: number,
  path: readonly string[],
  j: number,
): boolean {
  if (i === pattern.length) return j === path.length;
  const head = pattern[i] as string;
  if (head === '**') {
    return (
      globMatches(pattern, i + 1, path, j) ||
      (j < path.length && globMatches(pattern, i, path, j + 1))
    );
  }
  return (
    j < path.length &&
    segmentMatches(head, path[j] as string) &&
    globMatches(pattern, i + 1, path, j + 1)
  );
}

function matchesAny(patterns: readonly (readonly string[])[], path: string): boolean {
  const normalised = normalisePath(path).toLowerCase();
  if (normalised.length === 0) return false;
  const segments = normalised.split('/');
  return patterns.some((pattern) => globMatches(pattern, 0, segments, 0));
}

/** Whether a repository-relative path is test source or CI configuration. */
export function isTestHygienePath(path: string): boolean {
  return isTestSourcePath(path) || isCiPath(path);
}

export function isTestSourcePath(path: string): boolean {
  return matchesAny(TEST_SEGMENTS, path);
}

export function isCiPath(path: string): boolean {
  return matchesAny(CI_SEGMENTS, path);
}

// ─── Rules ──────────────────────────────────────────────────────────────────

export type TestHygieneRuleId =
  | 'test-hygiene/focused-test'
  | 'test-hygiene/skipped-test'
  | 'test-hygiene/hard-sleep'
  | 'test-hygiene/page-pause'
  | 'test-hygiene/tautological-assertion'
  | 'test-hygiene/empty-catch'
  | 'test-hygiene/ci-masked-failure'
  | 'test-hygiene/unreadable'
  | 'test-hygiene/ci-unpropagated-exit'
  | 'test-hygiene/brittle-selector'
  | 'test-hygiene/no-assertion'
  | 'test-hygiene/unawaited-assertion';

export type TestHygieneConfidence = 'deterministic' | 'heuristic';

export interface TestHygieneRule {
  kind: FindingKind;
  severity: FindingSeverity;
  dimension: HealthDimension;
  confidence: TestHygieneConfidence;
  /** Heuristic rules are off unless the caller asks for them. */
  defaultEnabled: boolean;
  helpUri: string | null;
  description: string;
}

export const TEST_HYGIENE_RULES: Readonly<Record<TestHygieneRuleId, TestHygieneRule>> = {
  'test-hygiene/focused-test': {
    kind: 'issue',
    severity: 'medium',
    dimension: 'test-effectiveness',
    confidence: 'deterministic',
    defaultEnabled: true,
    helpUri: null,
    description:
      'A focused test (`.only`, `fit`, `fdescribe`, `ftest`) runs alone and silently skips the rest of the file.',
  },
  'test-hygiene/skipped-test': {
    kind: 'issue',
    severity: 'low',
    dimension: 'test-effectiveness',
    confidence: 'deterministic',
    defaultEnabled: true,
    helpUri: null,
    description:
      'A skipped or todo test (`.skip`, `xit`, `xdescribe`, `test.todo`, `@Disabled`, `@Ignore`, `t.Skip`) is committed but never runs.',
  },
  'test-hygiene/hard-sleep': {
    kind: 'issue',
    severity: 'low',
    dimension: 'test-effectiveness',
    confidence: 'deterministic',
    defaultEnabled: true,
    helpUri: null,
    description:
      'A fixed sleep or delay in test code waits for a wall-clock interval instead of an observable condition.',
  },
  'test-hygiene/page-pause': {
    kind: 'issue',
    severity: 'medium',
    dimension: 'test-effectiveness',
    confidence: 'deterministic',
    defaultEnabled: true,
    helpUri: null,
    description:
      '`page.pause()` or a bare `debugger` stops a test and waits for a person, so a CI run hangs.',
  },
  'test-hygiene/tautological-assertion': {
    kind: 'issue',
    severity: 'medium',
    dimension: 'test-effectiveness',
    confidence: 'deterministic',
    defaultEnabled: true,
    helpUri: null,
    description: 'An assertion compares a literal against itself and can never fail.',
  },
  'test-hygiene/empty-catch': {
    kind: 'issue',
    severity: 'low',
    dimension: 'test-effectiveness',
    confidence: 'deterministic',
    defaultEnabled: true,
    helpUri: null,
    description:
      'A catch or except block that does nothing hides a failure instead of reporting it.',
  },
  'test-hygiene/ci-masked-failure': {
    kind: 'issue',
    severity: 'high',
    dimension: 'test-effectiveness',
    confidence: 'deterministic',
    defaultEnabled: true,
    helpUri: null,
    description:
      'A CI step that cannot fail (`continue-on-error: true`, `allow_failure: true`, `|| true`, `set +e`, `if: false`) turns a red check green.',
  },
  'test-hygiene/unreadable': {
    kind: 'issue',
    severity: 'info',
    dimension: 'test-effectiveness',
    confidence: 'deterministic',
    defaultEnabled: true,
    helpUri: null,
    description:
      'A matched file could not be read, or was over the size limit, so nothing in it was checked.',
  },
  'test-hygiene/ci-unpropagated-exit': {
    kind: 'issue',
    severity: 'low',
    dimension: 'test-effectiveness',
    confidence: 'heuristic',
    defaultEnabled: false,
    helpUri: null,
    description:
      'A check step pipes a command without `pipefail` or `set -e`, so the pipe reports the last command rather than the check.',
  },
  'test-hygiene/brittle-selector': {
    kind: 'issue',
    severity: 'low',
    dimension: 'test-effectiveness',
    confidence: 'heuristic',
    defaultEnabled: false,
    helpUri: null,
    description:
      'A positional or nth-child CSS selector, or a long XPath, breaks when unrelated markup changes.',
  },
  'test-hygiene/no-assertion': {
    kind: 'issue',
    severity: 'low',
    dimension: 'test-effectiveness',
    confidence: 'heuristic',
    defaultEnabled: false,
    helpUri: null,
    description: 'A test body contains no assertion, so it only proves the code did not throw.',
  },
  'test-hygiene/unawaited-assertion': {
    kind: 'issue',
    severity: 'low',
    dimension: 'test-effectiveness',
    confidence: 'heuristic',
    defaultEnabled: false,
    helpUri: null,
    description:
      'A promise-returning matcher (`.resolves` or `.rejects`) is used without `await`, so its failure is unobserved.',
  },
};

// ─── Lexing: code without strings or comments ───────────────────────────────

type Language = 'javascript' | 'python' | 'yaml';

function languageOf(path: string): Language {
  const normalised = path.toLowerCase();
  if (normalised.endsWith('.py') || normalised.endsWith('conftest.py')) return 'python';
  if (isCiPath(normalised)) return 'yaml';
  return 'javascript';
}

function blankRange(text: string, start: number, end: number): string {
  return text.slice(start, end).replace(/[^\n]/gu, ' ');
}

function stripJavascript(text: string): string {
  return stripJavascriptWith(text, false);
}

/** Where a JavaScript comment ends, or `null` when this position starts none. */
function javascriptCommentStop(text: string, i: number): number | null {
  if (text[i] !== '/') return null;
  if (text[i + 1] === '/') {
    const end = text.indexOf('\n', i);
    return end < 0 ? text.length : end;
  }
  if (text[i + 1] !== '*') return null;
  const end = text.indexOf('*/', i + 2);
  return end < 0 ? text.length : end + 2;
}

/** Longest JavaScript string end at this position, or `null` when none starts here. */
function javascriptStringStop(text: string, i: number): number | null {
  const character = text[i];
  if (character !== '"' && character !== "'" && character !== '`') return null;
  return stringEnd(text, i, character, character === '`');
}

function stripJavascriptWith(text: string, keepStrings: boolean): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const comment = javascriptCommentStop(text, i);
    if (comment !== null) {
      out += blankRange(text, i, comment);
      i = comment;
      continue;
    }
    const string = javascriptStringStop(text, i);
    if (string !== null) {
      out += keepStrings ? text.slice(i, string) : blankRange(text, i, string);
      i = string;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function stringEnd(text: string, open: number, quote: string, multiline: boolean): number {
  let i = open + 1;
  while (i < text.length) {
    const character = text[i];
    if (character === '\\') {
      i += 2;
      continue;
    }
    if (character === quote) return i + 1;
    if (character === '\n' && !multiline) return i;
    i += 1;
  }
  return text.length;
}

function stripPython(text: string): string {
  return stripPythonWith(text, false);
}

/** Where a Python comment ends, or `null` when this position starts none. */
function pythonCommentStop(text: string, i: number): number | null {
  if (text[i] !== '#') return null;
  const end = text.indexOf('\n', i);
  return end < 0 ? text.length : end;
}

/** Longest Python string end at this position, or `null` when none starts here. */
function pythonStringStop(text: string, i: number): number | null {
  const character = text[i];
  if (character !== '"' && character !== "'") return null;
  return text.slice(i, i + 3) === character.repeat(3)
    ? tripleStringEnd(text, i, character)
    : stringEnd(text, i, character, false);
}

function stripPythonWith(text: string, keepStrings: boolean): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const comment = pythonCommentStop(text, i);
    if (comment !== null) {
      out += blankRange(text, i, comment);
      i = comment;
      continue;
    }
    const string = pythonStringStop(text, i);
    if (string !== null) {
      out += keepStrings ? text.slice(i, string) : blankRange(text, i, string);
      i = string;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function tripleStringEnd(text: string, open: number, quote: string): number {
  const marker = quote.repeat(3);
  let i = open + 3;
  while (i < text.length) {
    if (text.startsWith(marker, i)) return i + 3;
    i += text[i] === '\\' ? 2 : 1;
  }
  return text.length;
}

/** YAML and shell: `#` starts a comment outside a quoted string; strings are blanked too. */
function stripYaml(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const character = text[i] as string;
    if (character === '#' && (i === 0 || /\s/u.test(text[i - 1] as string))) {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      out += blankRange(text, i, stop);
      i = stop;
      continue;
    }
    if (character === '"' || character === "'") {
      const stop = stringEnd(text, i, character, false);
      out += blankRange(text, i, stop);
      i = stop;
      continue;
    }
    out += character;
    i += 1;
  }
  return out;
}

function codeOf(path: string, text: string): string {
  switch (languageOf(path)) {
    case 'python':
      return stripPython(text);
    case 'yaml':
      return stripYaml(text);
    default:
      return stripJavascript(text);
  }
}

/** The same text with comments blanked but strings kept, for selectors. */
function commentsOnly(path: string, text: string): string {
  if (languageOf(path) === 'python') return stripPythonComments(text);
  return stripJavascriptComments(text);
}

function stripJavascriptComments(text: string): string {
  return stripJavascriptWith(text, true);
}

function stripPythonComments(text: string): string {
  return stripPythonWith(text, true);
}

/** Newline offsets, computed once per file so a match costs O(log lines), not O(file). */
function lineStartsOf(text: string): readonly number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function lineAt(starts: readonly number[], index: number): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((starts[middle] as number) <= index) low = middle + 1;
    else high = middle;
  }
  return low;
}

// ─── Public shape ───────────────────────────────────────────────────────────

export interface TestHygieneFile {
  path: string;
  text: string;
}

export interface TestHygieneOptions {
  /** Enable the heuristic rules; off by default so a guess never outranks a proof. */
  includeHeuristics?: boolean;
  /** Paths that matched but could not be read, reported as the honest "not checked" row. */
  unreadable?: readonly string[];
}

export interface TestHygieneScan {
  findings: CanonicalFinding[];
  filesScanned: number;
  ignored: number;
  truncated: boolean;
  heuristics: boolean;
}

class Findings {
  private readonly byFingerprint = new Map<string, CanonicalFinding>();

  add(ruleId: TestHygieneRuleId, path: string, line: number | null, match: string): void {
    const rule = TEST_HYGIENE_RULES[ruleId];
    const fingerprint = createHash('sha256')
      .update(`${ruleId}\u0000${path}\u0000${match}`)
      .digest('hex');
    if (this.byFingerprint.has(fingerprint)) return;
    this.byFingerprint.set(fingerprint, {
      fingerprint,
      tool: TEST_HYGIENE_TOOL,
      ruleId,
      kind: rule.kind,
      severity: rule.severity,
      dimension: rule.dimension,
      path: path.slice(0, 1000),
      line,
      message: rule.description,
      helpUri: rule.helpUri,
      fixAvailable: null,
    });
  }

  list(): CanonicalFinding[] {
    return [...this.byFingerprint.values()];
  }
}

// ─── Detectors ──────────────────────────────────────────────────────────────

const FOCUSED = [
  /\b(?:it|test|describe|context|suite|specify)\.only\s*\(/u,
  /(?<![\w.$])(?:fit|fdescribe|ftest)\s*\(/u,
];

const SKIPPED = [
  /\b(?:it|test|describe|context|suite|specify)\.(?:skip|todo|fixme)\s*\(/u,
  /(?<![\w.$])(?:xit|xtest|xdescribe|xcontext)\s*\(/u,
  /@(?:Disabled|Ignore)\b/u,
  /@?pytest\.mark\.(?:skip|skipif|xfail)\b/u,
  /\bpytest\.skip\s*\(/u,
  /@unittest\.skip/u,
  /\bt\.Skip(?:f|Now)?\s*\(/u,
];

const HARD_SLEEP = [
  /\bwaitForTimeout\s*\(/u,
  /\btime\.sleep\s*\(/u,
  /\bThread\.sleep\s*\(/u,
  /(?<![\w.$])sleep\s*\(/u,
  /(?<![\w.$])delay\s*\(/u,
];

const PAGE_PAUSE = [/\bpage\.pause\s*\(/u, /(?<![\w.$])debugger\b\s*;?/u];

const TAUTOLOGY = [
  /^\s*assert\s+(?:True|False)\s*$/mu,
  /\bassertTrue\s*\(\s*true\s*\)/u,
  /\bassertFalse\s*\(\s*false\s*\)/u,
];

const EMPTY_CATCH = [
  /\bcatch\s*\{\s*\}/u,
  /\bcatch\s*\([^)]*\)\s*\{\s*\}/u,
  /\.catch\s*\(\s*(?:\(\s*\w*\s*\)|\w+)\s*=>\s*(?:\{\s*\}|undefined|null)\s*\)/u,
  /^\s*except\b[^:]*:\s*pass\b/mu,
];

const CI_MASKING = [
  /\bcontinue-on-error\s*:\s*true\b/u,
  /\ballow_failure\s*:\s*true\b/u,
  /\|\|\s*true\b/u,
  /\|\|\s*exit\s+0\b/u,
  /\bset\s+\+e\b/u,
  /^\s*if\s*:\s*false\s*$/mu,
];

const CHECK_WORD =
  /\b(?:test|tests|lint|check|verify|coverage|e2e|playwright|vitest|jest|pytest|gate|scan|audit|typecheck)\b/iu;

const ASSERTION =
  /\bexpect\s*\(|\bassert(?:\.\w+|\w*)\s*\(|^\s*assert\s+\S|\.should\b|\bt\.(?:Error|Errorf|Fatal|Fatalf)\s*\(|\brequire\.\w+\s*\(/mu;

const BRITTLE_SELECTOR = [/:(?:nth-child|nth-of-type|nth-last-child|nth-last-of-type)\s*\(/gu];

const TEST_START = /\b(?:it|test|specify)\s*\(/gu;

function addLineMatches(
  findings: Findings,
  ruleId: TestHygieneRuleId,
  path: string,
  code: string,
  starts: readonly number[],
  patterns: readonly RegExp[],
): void {
  for (const pattern of patterns) {
    const global = new RegExp(pattern.source, `${pattern.flags.replace(/g/gu, '')}g`);
    for (const match of code.matchAll(global)) {
      findings.add(ruleId, path, lineAt(starts, match.index), match[0].trim());
    }
  }
}

function checkTestSource(
  path: string,
  raw: string,
  code: string,
  starts: readonly number[],
  findings: Findings,
  heuristics: boolean,
): void {
  addLineMatches(findings, 'test-hygiene/focused-test', path, code, starts, FOCUSED);
  addLineMatches(findings, 'test-hygiene/skipped-test', path, code, starts, SKIPPED);
  addLineMatches(findings, 'test-hygiene/hard-sleep', path, code, starts, HARD_SLEEP);
  addLineMatches(findings, 'test-hygiene/page-pause', path, code, starts, PAGE_PAUSE);
  addLineMatches(findings, 'test-hygiene/tautological-assertion', path, code, starts, TAUTOLOGY);
  checkTautology(path, code, starts, findings);
  addLineMatches(findings, 'test-hygiene/empty-catch', path, code, starts, EMPTY_CATCH);
  if (!heuristics) return;
  checkNoAssertion(path, code, starts, findings);
  checkUnawaited(path, code, starts, findings);
  checkBrittleSelector(path, raw, starts, findings);
}

function recordTautology(
  path: string,
  starts: readonly number[],
  findings: Findings,
  match: RegExpMatchArray,
  reason: string,
): void {
  if ((match[1] ?? '').trim() !== (match[2] ?? '').trim()) return;
  findings.add(
    'test-hygiene/tautological-assertion',
    path,
    lineAt(starts, match.index ?? 0),
    reason,
  );
}

function checkTautology(
  path: string,
  code: string,
  starts: readonly number[],
  findings: Findings,
): void {
  for (const match of code.matchAll(
    /\bexpect\s*\(\s*(true|false|-?\d[\d.]*)\s*\)\s*\.\s*to(?:Be|Equal|StrictEqual)\s*\(\s*([^\s)\n][^)\n]*?)\)/gu,
  )) {
    recordTautology(path, starts, findings, match, 'literal-equals-itself');
  }
  for (const match of code.matchAll(
    /\bassert(?:Equals?|Equal)\s*\(\s*(-?\d[\d.]*)\s*,\s*([^\s,)\n][^,)\n]*?)\)/gu,
  )) {
    recordTautology(path, starts, findings, match, 'literal-equals-itself');
  }
  for (const match of code.matchAll(
    /\bassertEqual\s*\(\s*([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)\s*\)/gu,
  )) {
    recordTautology(path, starts, findings, match, 'value-equals-itself');
  }
  for (const match of code.matchAll(/\bassert\s+([A-Za-z_]\w*)\s*==\s*([A-Za-z_]\w*)\b/gu)) {
    recordTautology(path, starts, findings, match, 'value-equals-itself');
  }
}

/** The brace range of one test's body, or `null` when the declaration has no body. */
function testBodyRange(
  code: string,
  ends: ArrayLike<number>,
  open: number,
): { start: number; end: number } | null {
  const declaration = code.slice(open, open + 500);
  const arrow = declaration.indexOf('=>');
  const fn = declaration.indexOf('function');
  const from = arrow >= 0 ? arrow : fn;
  if (from < 0) return null;
  const start = code.indexOf('{', open + from);
  if (start < 0) return null;
  const end = ends[start] as number;
  return end < 0 ? null : { start, end };
}

function checkNoAssertion(
  path: string,
  code: string,
  starts: readonly number[],
  findings: Findings,
): void {
  const ends = braceEnds(code);
  const assertions = [...code.matchAll(assertionPattern())]
    .map((match) => match.index as number)
    .sort((left, right) => left - right);
  for (const match of code.matchAll(TEST_START)) {
    const open = match.index as number;
    const body = testBodyRange(code, ends, open);
    if (body === null) continue;
    if (hasIndexBetween(assertions, body.start, body.end)) continue;
    findings.add('test-hygiene/no-assertion', path, lineAt(starts, open), 'test-without-assertion');
  }
}

function assertionPattern(): RegExp {
  return new RegExp(ASSERTION.source, `${ASSERTION.flags.replace(/g/gu, '')}g`);
}

/** One pass: the closing brace for every opening one, so a test body is O(1) to bound. */
function braceEnds(code: string): Int32Array {
  const ends = new Int32Array(code.length).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < code.length; i += 1) {
    if (code[i] === '{') stack.push(i);
    else if (code[i] === '}' && stack.length > 0) {
      ends[stack.pop() as number] = i;
    }
  }
  return ends;
}

function hasIndexBetween(sorted: readonly number[], low: number, high: number): boolean {
  let left = 0;
  let right = sorted.length;
  while (left < right) {
    const middle = (left + right) >> 1;
    if ((sorted[middle] as number) < low) left = middle + 1;
    else right = middle;
  }
  return left < sorted.length && (sorted[left] as number) <= high;
}

function checkUnawaited(
  path: string,
  code: string,
  starts: readonly number[],
  findings: Findings,
): void {
  for (const match of code.matchAll(/\bexpect\s*\(/gu)) {
    const before = code.slice(Math.max(0, match.index - 12), match.index);
    if (/\b(?:await|return)\s*$/u.test(before)) continue;
    const after = code.slice(match.index, match.index + 200);
    const promised = /\.\s*(?:resolves|rejects)\b/u.exec(after);
    if (promised === null) continue;
    findings.add(
      'test-hygiene/unawaited-assertion',
      path,
      lineAt(starts, match.index),
      promised[0].trim(),
    );
  }
}

function checkBrittleSelector(
  path: string,
  raw: string,
  starts: readonly number[],
  findings: Findings,
): void {
  const keptStrings = commentsOnly(path, raw);
  for (const pattern of BRITTLE_SELECTOR) {
    for (const match of keptStrings.matchAll(pattern)) {
      findings.add(
        'test-hygiene/brittle-selector',
        path,
        lineAt(starts, match.index),
        match[0].slice(0, 200),
      );
    }
  }
  for (const match of keptStrings.matchAll(/\/\/[^\s'"`]+/gu)) {
    const segments = match[0].split('/').filter((segment) => segment !== '');
    if (segments.length < 4) continue;
    findings.add(
      'test-hygiene/brittle-selector',
      path,
      lineAt(starts, match.index),
      match[0].slice(0, 200),
    );
  }
}

function checkCi(
  path: string,
  code: string,
  starts: readonly number[],
  findings: Findings,
  heuristics: boolean,
): void {
  const lines = code.split(/\r?\n/u);
  for (const pattern of CI_MASKING) {
    const global = new RegExp(pattern.source, `${pattern.flags}g`);
    for (const match of code.matchAll(global)) {
      const line = lineAt(starts, match.index);
      if (!withinCheck(lines, line)) continue;
      findings.add('test-hygiene/ci-masked-failure', path, line, match[0].trim());
    }
  }
  if (heuristics) checkUnpropagatedExit(path, lines, findings);
}

function withinCheck(lines: readonly string[], line: number): boolean {
  const from = Math.max(0, line - 15);
  return lines.slice(from, line).some((text) => CHECK_WORD.test(text));
}

function checkUnpropagatedExit(path: string, lines: readonly string[], findings: Findings): void {
  lines.forEach((line, index) => {
    if (!/^\s*run\s*:\s*[|>]/u.test(line) && !/^\s*-\s*run\s*:\s*[|>]/u.test(line)) return;
    const indent = leadingSpaces(line);
    const block: string[] = [];
    for (let i = index + 1; i < lines.length; i += 1) {
      const next = lines[i] as string;
      if (next.trim() !== '' && leadingSpaces(next) <= indent) break;
      block.push(next);
    }
    const body = block.join('\n');
    if (!CHECK_WORD.test(body)) return;
    if (!/\|/u.test(body)) return;
    if (/\bpipefail\b|\bset\s+-e\b/u.test(body)) return;
    findings.add('test-hygiene/ci-unpropagated-exit', path, index + 1, 'run-block-with-pipe');
  });
}

function leadingSpaces(line: string): number {
  return line.length - line.trimStart().length;
}

function addUnreadable(path: string, findings: Findings): void {
  findings.add('test-hygiene/unreadable', normalisePath(path), null, 'unreadable');
}

// ─── Scanning ───────────────────────────────────────────────────────────────

/**
 * Scan test and CI source. Files whose path is neither are ignored and not counted, so a caller
 * may pass a whole tree. `truncated` is `true` when a limit stopped the scan: the caller must
 * then store the findings with `complete: false`, so an absent finding is not read as a fix.
 */
/** The paths the caller could not read, recorded so an absent finding is not a fix. */
function recordUnreadable(options: TestHygieneOptions, findings: Findings): boolean {
  let truncated = false;
  for (const raw of options.unreadable ?? []) {
    if (!isTestHygienePath(raw)) continue;
    addUnreadable(raw, findings);
    truncated = true;
  }
  return truncated;
}

interface ScannedFile {
  scanned: boolean;
  ignored: boolean;
  truncated: boolean;
}

function scanOneFile(
  file: TestHygieneFile,
  scannedSoFar: number,
  findings: Findings,
  heuristics: boolean,
): ScannedFile {
  const path = normalisePath(file.path);
  if (!isTestHygienePath(path)) return { scanned: false, ignored: true, truncated: false };
  if (scannedSoFar >= MAX_TEST_HYGIENE_FILES) {
    return { scanned: false, ignored: true, truncated: true };
  }
  if (Buffer.byteLength(file.text, 'utf8') > MAX_TEST_HYGIENE_FILE_BYTES) {
    addUnreadable(path, findings);
    return { scanned: false, ignored: true, truncated: true };
  }
  const code = codeOf(path, file.text);
  const starts = lineStartsOf(code);
  if (isTestSourcePath(path)) checkTestSource(path, file.text, code, starts, findings, heuristics);
  else checkCi(path, code, starts, findings, heuristics);
  return { scanned: true, ignored: false, truncated: false };
}

export function scanTestHygiene(
  files: readonly TestHygieneFile[],
  options: TestHygieneOptions = {},
): TestHygieneScan {
  const findings = new Findings();
  const heuristics = options.includeHeuristics === true;
  let filesScanned = 0;
  let ignored = 0;
  let truncated = recordUnreadable(options, findings);
  for (const file of files) {
    const result = scanOneFile(file, filesScanned, findings, heuristics);
    if (result.scanned) filesScanned += 1;
    if (result.ignored) ignored += 1;
    truncated ||= result.truncated;
  }
  return { findings: findings.list(), filesScanned, ignored, truncated, heuristics };
}
