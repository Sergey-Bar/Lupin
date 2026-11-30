import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { optional, parseOptions } from './args.js';
import { branchOf, commitOf, pullRequestOf, type Io } from './commands.js';
import { baseOf, gitWith, type Git } from './diff-guard-command.js';
import { EXIT, usage, type ExitCode } from './errors.js';
import { githubTarget, postBranchVerdictToGitHub } from './github-post.js';
import { send } from './http.js';
import { projectUrl, resolveOriginTarget, resolveTarget, type Target } from './target.js';

/**
 * `lupin verdict --branch <b> --commit <sha> [--base <ref>] [--project <id>|--all-projects]`
 * `              [--changed-files <json|file|->] [--wait 15m] [--post] [--json]`
 *
 * One pull-request answer: the gate, the test impact and the flakiness of the head, judged
 * by the project's own `health.branchVerdict` policy. Without `--changed-files` it reads the
 * change from git here (`--name-status` and `--unified=0`), so the job sends paths and line
 * numbers, never a line of source.
 *
 * The poll is bounded. A head run still streaming at the deadline makes the answer `unknown`
 * and the exit code 1, and the printed sentence names the run that was still in progress —
 * a server request is never held open waiting for CI.
 */

interface ChangedFile {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  addedLines?: number[];
}

interface VerdictAnswer {
  projectId?: string;
  branch?: string;
  commit?: string;
  verdict?: string;
  pending?: boolean;
  reasons?: unknown;
  tests?: { runIds?: unknown; unfinished?: unknown };
  projects?: VerdictAnswer[];
  githubPayload?: unknown;
}

const STATUS: Readonly<Record<string, ChangedFile['status']>> = {
  A: 'added',
  M: 'modified',
  T: 'modified',
  D: 'deleted',
  R: 'renamed',
};

const STATUSES: ReadonlySet<string> = new Set(['added', 'modified', 'deleted', 'renamed']);

const DEFAULT_WAIT_MS = 15 * 60_000;
const POLL_MS = 5_000;

/** `--wait 15m`, `--wait 30s` or `--wait 900000` (milliseconds without a unit). */
export function parseWait(raw: string | undefined): number {
  if (raw === undefined || raw === '') return DEFAULT_WAIT_MS;
  const match = /^(\d+)(ms|s|m|h)?$/u.exec(raw.trim());
  if (match === null) throw usage(`--wait is a span like 15m, 30s or 900000: ${raw}`);
  const value = Number(match[1]);
  const unit = match[2] ?? 'ms';
  const factor = unit === 'ms' ? 1 : unit === 's' ? 1_000 : unit === 'm' ? 60_000 : 3_600_000;
  const ms = value * factor;
  if (!Number.isFinite(ms) || ms < 1_000) throw usage('--wait is at least 1s.');
  return Math.min(ms, 3_600_000);
}

function lines(output: string): string[] {
  return output
    .split('\n')
    .map((line) => line.replace(/\r$/u, ''))
    .filter((line) => line !== '');
}

interface DiffState {
  file: string | null;
  line: number;
  remaining: number;
}

/** The path a `+++ b/path` header names; `/dev/null` means the file was removed. */
function fileFromHeader(row: string): string | null {
  const header = row.slice(4).split('\t')[0]?.trim() ?? '';
  return header === '/dev/null' ? null : header.replace(/^b\//u, '');
}

/** The new side's first line and length from `@@ -a,b +c,d @@`; one line when `,d` is absent. */
function hunkFromHeader(row: string): { line: number; remaining: number } | null {
  const startMatch = /\+(\d+)/u.exec(row.slice(3));
  if (startMatch === null) return null;
  const countMatch = /\+(\d+),(\d+)/u.exec(row.slice(3));
  return {
    line: Number(startMatch[1]),
    remaining: countMatch === null ? 1 : Number(countMatch[2]),
  };
}

/** A header row's new state, or `null` when the row is a content line. */
function headerState(state: DiffState, row: string): DiffState | null {
  if (row.startsWith('diff --git ')) return { file: null, line: 0, remaining: 0 };
  if (row.startsWith('+++ ')) return { ...state, file: fileFromHeader(row) };
  if (!row.startsWith('@@ ')) return null;
  const hunk = hunkFromHeader(row);
  return hunk === null ? state : { ...state, ...hunk };
}

/** A content row's new state, and the line it adds when it is an addition. */
function contentState(state: DiffState, row: string, added: Map<string, number[]>): DiffState {
  if (state.file === null) return state;
  if (row.startsWith('+')) {
    added.set(state.file, [...(added.get(state.file) ?? []), state.line]);
    return { ...state, line: state.line + 1, remaining: state.remaining - 1 };
  }
  if (row.startsWith('-')) return state;
  return state.remaining > 0
    ? { ...state, line: state.line + 1, remaining: state.remaining - 1 }
    : state;
}

/** Added new-file line numbers per path, from a `--unified=0` diff. */
export function addedLinesFromDiff(text: string): Map<string, number[]> {
  const added = new Map<string, number[]>();
  let state: DiffState = { file: null, line: 0, remaining: 0 };
  for (const raw of text.split('\n')) {
    const row = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const header = headerState(state, row);
    if (header !== null) {
      state = header;
      continue;
    }
    state = contentState(state, row, added);
  }
  return added;
}
/** The change from git here, or a usage error that names the fetch-depth fix. */
export async function changedFilesFromGit(io: Io, base: string, git: Git): Promise<ChangedFile[]> {
  const [names, diff] = await Promise.all([
    git(['diff', '--name-status', '--no-renames', `${base}...HEAD`], io.cwd),
    git(['diff', '--unified=0', '--no-renames', `${base}...HEAD`], io.cwd),
  ]);
  if (names.code !== 0 || diff.code !== 0) {
    throw usage(
      `git could not compare with ${base}. Is it fetched? On GitHub Actions, check out with fetch-depth: 0.`,
    );
  }
  const added = addedLinesFromDiff(diff.stdout);
  return lines(names.stdout).map((row) => {
    const [letter = '', rawPath = ''] = row.split('\t');
    const status = STATUS[letter[0] ?? ''] ?? 'modified';
    const filePath = rawPath.replace(/\\/gu, '/');
    const numbers = added.get(filePath);
    return {
      path: filePath,
      status,
      ...(numbers === undefined ? {} : { addedLines: numbers }),
    };
  });
}

/** The text `--changed-files` names: inline JSON, a file, or standard input. */
async function suppliedText(io: Io, value: string): Promise<string> {
  if (value === '-') {
    if (io.stdin === undefined) throw usage('--changed-files - needs standard input.');
    return io.stdin();
  }
  const trimmed = value.trimStart();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) return value;
  return readFile(path.resolve(io.cwd, value), 'utf8').catch(() => {
    throw usage(`Cannot read --changed-files ${value}`);
  });
}

function parseChangedFile(entry: unknown): ChangedFile {
  if (typeof entry !== 'object' || entry === null) throw usage('A changed file is an object.');
  const record = entry as { path?: unknown; status?: unknown; addedLines?: unknown };
  if (typeof record.path !== 'string' || record.path === '') {
    throw usage('A changed file needs a path.');
  }
  const status =
    typeof record.status === 'string' && STATUSES.has(record.status)
      ? (record.status as ChangedFile['status'])
      : null;
  if (status === null) throw usage(`Unknown status for ${record.path}.`);
  const addedLines = Array.isArray(record.addedLines)
    ? record.addedLines.filter((line): line is number => Number.isInteger(line) && line > 0)
    : undefined;
  return { path: record.path, status, ...(addedLines === undefined ? {} : { addedLines }) };
}

/** `--changed-files` as inline JSON, a file, or `-` read from stdin. */
async function suppliedFiles(io: Io, value: string): Promise<ChangedFile[]> {
  const text = await suppliedText(io, value);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw usage('--changed-files is not JSON.');
  }
  if (Array.isArray(parsed)) return parsed.map(parseChangedFile);
  const wrapped =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as { changedFiles?: unknown }).changedFiles
      : undefined;
  if (!Array.isArray(wrapped)) {
    throw usage('--changed-files is an array or { changedFiles: [] }.');
  }
  return wrapped.map(parseChangedFile);
}
function asAnswer(value: unknown): VerdictAnswer | null {
  if (typeof value !== 'object' || value === null) return null;
  return value as VerdictAnswer;
}

function reasonLines(answer: VerdictAnswer | null): string[] {
  return Array.isArray(answer?.reasons) ? answer.reasons.map(String) : [];
}

function isPending(answer: VerdictAnswer | null): boolean {
  return answer?.pending === true;
}

/** The unfinished run a timeout names, or `null` when the answer does not say. */
export function unfinishedRun(answer: VerdictAnswer | null): string | null {
  const ids = answer?.tests?.runIds;
  return Array.isArray(ids) && typeof ids[0] === 'string' ? ids[0] : null;
}

interface PollOptions {
  deps: {
    read: () => Promise<VerdictAnswer | null>;
    sleep: (ms: number) => Promise<void>;
    now: () => number;
  };
  deadline: number;
}

/** Poll until the answer is not pending, or the deadline. Never holds a request open. */
async function poll({ deps, deadline }: PollOptions): Promise<{
  answer: VerdictAnswer | null;
  timedOut: boolean;
}> {
  let answer = await deps.read();
  while (isPending(answer)) {
    if (deps.now() >= deadline) return { answer, timedOut: true };
    await deps.sleep(Math.min(POLL_MS, Math.max(1_000, deadline - deps.now())));
    answer = await deps.read();
  }
  return { answer, timedOut: false };
}

function verdictExit(answer: VerdictAnswer | null, payload: unknown): ExitCode {
  const conclusion = checkConclusions(payload)[0];
  if (conclusion !== undefined) return conclusion === 'failure' ? EXIT.gateFailed : EXIT.ok;
  return answer?.verdict === 'failed' || answer?.verdict === 'unknown' ? EXIT.gateFailed : EXIT.ok;
}

function checkConclusions(payload: unknown): string[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const checks = (payload as { checks?: unknown }).checks;
  return Array.isArray(checks)
    ? checks.flatMap((check) =>
        typeof check === 'object' &&
        check !== null &&
        typeof (check as { conclusion?: unknown }).conclusion === 'string'
          ? [(check as { conclusion: string }).conclusion]
          : [],
      )
    : [];
}

function printAnswer(io: Io, answer: VerdictAnswer | null, projects: readonly string[]): void {
  const verdict = answer?.verdict ?? 'unknown';
  io.out(
    `Branch verdict on ${answer?.branch ?? ''} (${(answer?.commit ?? '').slice(0, 12)}): ${verdict}`,
  );
  const reasons = reasonLines(answer);
  for (const reason of reasons) io.out(`- ${reason}`);
  if (projects.length > 0) io.out(`Projects: ${projects.join(', ')}`);
  if (reasons.length === 0 && verdict === 'passed') io.out('- Every check passed.');
}

/**
 * A payload whose pending answer timed out is turned into a failure naming the run: the
 * check is what a required status reads, and a timeout must not look like a pass.
 */
export function markTimeout(payload: unknown, runId: string | null): unknown {
  if (typeof payload !== 'object' || payload === null) return payload;
  const record = payload as { checks?: unknown };
  if (!Array.isArray(record.checks)) return payload;
  return {
    ...record,
    checks: record.checks.map((check) => {
      if (typeof check !== 'object' || check === null) return check;
      const entry = check as { output?: { summary?: unknown } };
      const summary = typeof entry.output?.summary === 'string' ? entry.output.summary : '';
      return {
        ...entry,
        conclusion: 'failure',
        output: {
          ...(entry.output ?? {}),
          summary: [
            `Timed out waiting for the head run${runId === null ? '' : ` \`${runId}\``} to finish.`,
            summary,
          ]
            .filter((line) => line !== '')
            .join('\n'),
        },
      };
    }),
  };
}

function payloadOf(answer: unknown): unknown {
  if (typeof answer !== 'object' || answer === null) return null;
  return (answer as { githubPayload?: unknown }).githubPayload ?? null;
}

interface VerdictRuntime {
  io: Io & { err: (line: string) => void };
  target: Target;
  branch: string;
  commit: string;
  pullRequest: number | undefined;
  forge: ReturnType<typeof githubTarget> | null;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  deadline: number;
  waitMs: number;
  json: boolean;
}

interface ProjectForCheckout {
  id: string;
  repoPath: string;
  name: string;
}

async function postProject(
  rt: VerdictRuntime,
  body: unknown,
  projectId?: string,
): Promise<VerdictAnswer | null> {
  const target = projectId === undefined ? rt.target : { ...rt.target, project: projectId };
  return asAnswer(
    await send(rt.io.fetch, target, projectUrl(target, '/branch-verdict'), {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify(body),
    }),
  );
}

async function readProject(rt: VerdictRuntime): Promise<VerdictAnswer | null> {
  return asAnswer(
    await send(
      rt.io.fetch,
      rt.target,
      projectUrl(rt.target, '/branch-verdict', { branch: rt.branch, commit: rt.commit }),
      { method: 'GET' },
    ),
  );
}

/** Posts the server-rendered checks and comment. `null` is "nothing to refuse". */
async function postRendered(rt: VerdictRuntime, answer: unknown): Promise<ExitCode | null> {
  if (rt.forge === null) return null;
  const payload = payloadOf(answer);
  if (payload === null) {
    rt.io.out('The server sent nothing to post; this install may not render a branch verdict.');
    return EXIT.refused;
  }
  for (const line of await postBranchVerdictToGitHub(
    rt.io.fetch,
    rt.forge,
    payload,
    rt.pullRequest,
  )) {
    rt.io.out(line);
  }
  return null;
}

async function finish(
  rt: VerdictRuntime,
  answer: VerdictAnswer | null,
  projects: readonly string[],
): Promise<ExitCode> {
  if (rt.json) rt.io.out(JSON.stringify(answer));
  else printAnswer(rt.io, answer, projects);
  const refused = await postRendered(rt, answer);
  return refused ?? verdictExit(answer, payloadOf(answer));
}

async function timedOut(
  rt: VerdictRuntime,
  pendingAnswer: VerdictAnswer | null,
  label: string,
): Promise<ExitCode> {
  const runId = unfinishedRun(pendingAnswer);
  const suffix = runId === null ? '' : ` (run ${runId} still in progress)`;
  rt.io.err(`Timed out after ${String(rt.waitMs)}ms waiting for ${label}${suffix}.`);
  // A timeout is a failure whether or not a payload could be posted.
  await postRendered(rt, markTimeout(payloadOf(pendingAnswer), runId));
  return EXIT.gateFailed;
}

function pollAnswer(
  rt: VerdictRuntime,
  read: () => Promise<VerdictAnswer | null>,
): ReturnType<typeof poll> {
  return poll({ deps: { read, sleep: rt.sleep, now: rt.now }, deadline: rt.deadline });
}

async function singleProject(rt: VerdictRuntime, body: unknown): Promise<ExitCode> {
  let answer = await postProject(rt, body);
  if (isPending(answer)) {
    const polled = await pollAnswer(rt, () => readProject(rt));
    if (polled.timedOut) return timedOut(rt, answer, "this commit's run");
    // One more POST: it evaluates now and returns the rendered payload for this head.
    answer = await postProject(rt, body);
  }
  return finish(rt, answer, []);
}

function projectRows(listed: unknown): unknown[] {
  if (typeof listed !== 'object' || listed === null) return [];
  const projects = (listed as { projects?: unknown }).projects;
  return Array.isArray(projects) ? (projects as unknown[]) : [];
}

function projectForCheckout(row: unknown, rc: string): ProjectForCheckout | null {
  if (typeof row !== 'object' || row === null) return null;
  const record = row as { id?: unknown; repoPath?: unknown; name?: unknown };
  if (
    typeof record.id !== 'string' ||
    typeof record.repoPath !== 'string' ||
    typeof record.name !== 'string'
  ) {
    return null;
  }
  return path.resolve(record.repoPath).toLowerCase() === rc
    ? { id: record.id, repoPath: record.repoPath, name: record.name }
    : null;
}

async function projectsForCheckout(rt: VerdictRuntime): Promise<ProjectForCheckout[]> {
  const listed = await send(rt.io.fetch, rt.target, new URL('/api/v1/projects', rt.target.origin), {
    method: 'GET',
  });
  const rc = path.resolve(rt.io.cwd).toLowerCase();
  return projectRows(listed).flatMap((row) => {
    const project = projectForCheckout(row, rc);
    return project === null ? [] : [project];
  });
}

function portfolioUrl(rt: VerdictRuntime, mine: readonly ProjectForCheckout[]): URL {
  const query = new URLSearchParams({ branch: rt.branch, commit: rt.commit });
  const repoPath = mine[0]?.repoPath;
  if (repoPath !== undefined) query.set('repoPath', repoPath);
  if (rt.pullRequest !== undefined) query.set('pullRequest', String(rt.pullRequest));
  return new URL(`/api/v1/branch-verdict?${query.toString()}`, rt.target.origin);
}

async function readPortfolio(rt: VerdictRuntime, mine: readonly ProjectForCheckout[]) {
  return asAnswer(await send(rt.io.fetch, rt.target, portfolioUrl(rt, mine), { method: 'GET' }));
}

function anyPending(answer: VerdictAnswer | null): boolean {
  return answer?.projects?.some((project) => project.pending === true) === true;
}

async function allProjects(rt: VerdictRuntime, body: unknown): Promise<ExitCode> {
  const mine = await projectsForCheckout(rt);
  if (mine.length === 0) {
    throw usage(
      'No project is registered for this checkout. Register it, or name one with --project.',
    );
  }
  for (const project of mine) await postProject(rt, body, project.id);
  let answer = await readPortfolio(rt, mine);
  if (anyPending(answer)) {
    const polled = await pollAnswer(rt, () => readPortfolio(rt, mine));
    if (polled.timedOut) return timedOut(rt, polled.answer, 'the head run');
    answer = polled.answer;
  }
  return finish(
    rt,
    answer,
    mine.map((project) => project.name),
  );
}

export async function verdict(
  argv: readonly string[],
  io: Io & { err: (line: string) => void; git?: Git },
): Promise<ExitCode> {
  const parsed = parseOptions(argv, {
    values: ['project', 'branch', 'commit', 'base', 'changed-files', 'wait', 'pr'],
    switches: ['all-projects', 'post', 'json'],
  });
  const branch = branchOf(io, optional(parsed, 'branch'));
  const commit = commitOf(io, optional(parsed, 'commit'));
  if (branch === undefined || branch === '') throw usage('--branch is required');
  if (commit === undefined) throw usage('--commit is required');
  const pullRequest = pullRequestOf(optional(parsed, 'pr'));
  const all = parsed.switches.has('all-projects');
  const waitMs = parseWait(optional(parsed, 'wait'));
  const now = () => io.now().getTime();
  // Checked before the server call, so a job without its forge token says so at once.
  const forge = parsed.switches.has('post') ? githubTarget(io.env) : null;
  const target = all
    ? resolveOriginTarget(io.env)
    : resolveTarget(io.env, optional(parsed, 'project'));
  const changed = optional(parsed, 'changed-files');
  // The base is only needed to read git; a caller that sends its changed files is not
  // required to have fetched anything.
  const base =
    changed === undefined ? baseOf(io, optional(parsed, 'base')) : optional(parsed, 'base');
  const changedFiles =
    changed === undefined
      ? await changedFilesFromGit(
          io,
          base as string,
          io.git ?? gitWith({ limit: 16 * 1024 * 1024 }),
        )
      : await suppliedFiles(io, changed);
  const body = {
    branch,
    commit,
    ...(base === undefined ? {} : { base }),
    ...(pullRequest === undefined ? {} : { pullRequest }),
    changedFiles,
  };
  const rt: VerdictRuntime = {
    io,
    target,
    branch,
    commit,
    pullRequest,
    forge,
    sleep: io.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms))),
    now,
    waitMs,
    deadline: now() + waitMs,
    json: parsed.switches.has('json'),
  };
  return all ? allProjects(rt, body) : singleProject(rt, body);
}
