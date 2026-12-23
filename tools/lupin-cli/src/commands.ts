import { mkdir, open, realpath, writeFile, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { collectAgentConfig } from './agent-config.js';
import { collectTestHygiene } from './test-hygiene.js';
import { optional, parseOptions, required } from './args.js';
import { CliError, EXIT, usage, type ExitCode } from './errors.js';
import { githubTarget, payloadOf, postToGitHub, type GitHubTarget } from './github-post.js';
import {
  gitlabTarget,
  isGitLabCi,
  mergeRequestOf,
  postToGitLab,
  type GitLabTarget,
} from './gitlab-post.js';
import { send } from './http.js';
import { projectUrl, resolveTarget, type Target } from './target.js';

export interface Io {
  env: Readonly<Record<string, string | undefined>>;
  cwd: string;
  fetch: typeof fetch;
  out: (line: string) => void;
  /** The clock, for a deployment's `createdAt`. */
  now: () => Date;
  /** The checked-out commit's time, for `shard`. Defaults to asking git. */
  commitTime?: () => Promise<string | undefined>;
  /** Reads a request body from standard input, for `--changed-files -`. */
  stdin?: () => Promise<string>;
  /** The clock the verdict poll waits on. Defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
}

const COMMIT = /^[0-9a-f]{7,64}$/iu;
const DIGEST = /^sha256:[0-9a-f]{64}$/iu;

/** The branch and commit CI is building, from the flags or GitHub Actions', GitLab CI's or Jenkins' own variables. */
export function branchOf(io: Io, flag: string | undefined): string | undefined {
  // The first CI variable that is set and not empty: on a push GitHub sets GITHUB_HEAD_REF to ''.
  const fromCi = [
    io.env['GITHUB_HEAD_REF'],
    io.env['GITHUB_REF_NAME'],
    io.env['CI_MERGE_REQUEST_SOURCE_BRANCH_NAME'],
    io.env['CI_COMMIT_REF_NAME'],
    // Jenkins: a pull request build's source branch, then the multibranch job's branch.
    io.env['CHANGE_BRANCH'],
    io.env['BRANCH_NAME'],
  ].find((value) => value !== undefined && value !== '');
  return flag ?? io.env['LUPIN_BRANCH'] ?? fromCi;
}
export function commitOf(io: Io, flag: string | undefined): string | undefined {
  const commit =
    flag ??
    io.env['LUPIN_COMMIT'] ??
    io.env['GITHUB_SHA'] ??
    io.env['CI_COMMIT_SHA'] ??
    io.env['GIT_COMMIT'];
  if (commit !== undefined && commit !== '' && !COMMIT.test(commit)) {
    throw usage(`Not a commit sha: ${commit}`);
  }
  return commit === '' ? undefined : commit;
}

export function target(io: Io, parsed: { values: Map<string, string> }): Target {
  return resolveTarget(io.env, parsed.values.get('project'));
}

/** `--pr`, as a pull request number; refused unless it is a positive integer. */
export function pullRequestOf(flag: string | undefined): number | undefined {
  if (flag === undefined) return undefined;
  const number = Number(flag);
  if (!(Number.isInteger(number) && number > 0)) {
    throw usage(`--pr is a pull request number: ${flag}`);
  }
  return number;
}

/** Whether `target` is the root or inside it, by path segments rather than by prefix. */
function inside(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${path.sep}`);
}

/**
 * The JSON object a success answer has to be.
 *
 * `send` returns the body of any 2xx, and `bodyOf` returns the raw text when the body is
 * not JSON. A `LUPIN_URL` pointed at the web app answered `/api/v1/…` with `index.html` and
 * 200, and every command read `answer?.findings ?? 0` from a string and reported success
 * with nothing uploaded. The contract is one object; anything else is a refusal, not a zero.
 */
function answerObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CliError(
      `${what} answered with something that is not JSON; refusing to report it as success`,
      EXIT.refused,
    );
  }
  return value as Record<string, unknown>;
}

/** `lupin upload --format <f> --file <path> [--branch --commit --digest --source-root]` */
export async function upload(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, {
    values: ['project', 'format', 'file', 'branch', 'commit', 'digest', 'source-root'],
  });
  const format = required(parsed, 'format');
  const file = required(parsed, 'file');
  const digest = optional(parsed, 'digest');
  if (digest !== undefined && !DIGEST.test(digest)) throw usage('--digest is sha256:<64 hex>');
  const destination = target(io, parsed);
  // The path is resolved and checked before it is read. A repository can commit the report
  // as a link to a host file (`~/.ssh/id_ed25519`, a cloud credential), and `readFile`
  // followed it and posted the bytes; `agent-config` already refused links, and this is the
  // same rule at the one door that takes a named file.
  const root = await realpath(io.cwd);
  let bytes: Uint8Array<ArrayBuffer>;
  let handle: FileHandle | undefined;
  try {
    const resolved = await realpath(path.resolve(io.cwd, file));
    if (!inside(root, resolved)) throw new Error('outside the working directory');
    // One open, then the stat and the read from that descriptor. A stat-then-read by path
    // is a check-then-use race CodeQL reports as high (`js/file-system-race`): the file
    // can be replaced between the two calls. The descriptor pins the file the check saw.
    handle = await open(resolved, 'r');
    if (!(await handle.stat()).isFile()) throw new Error('not a regular file');
    bytes = new Uint8Array(await handle.readFile());
  } catch {
    // A scanner that wrote nothing is not a clean scan, and a link out of the tree is not
    // a report.
    throw usage(
      `Report ${file} was not written inside the working directory; the scanner did not produce it.`,
    );
  } finally {
    await handle?.close();
  }
  const url = projectUrl(destination, '/health/reports', {
    format,
    branch: branchOf(io, optional(parsed, 'branch')),
    commit: commitOf(io, optional(parsed, 'commit')),
    digest,
    sourceRoot: optional(parsed, 'source-root', io.env['GITHUB_WORKSPACE']),
  });
  const answer = answerObject(
    await send(io.fetch, destination, url, {
      method: 'POST',
      body: bytes,
      contentType: 'application/octet-stream',
    }),
    'The upload',
  );
  const result = answer as unknown as {
    findings?: { new?: number };
    grade?: { letter?: string | null };
  };
  io.out(
    `Uploaded ${file} as ${format}: ${String(result.findings?.new ?? 0)} new finding(s), grade ${result.grade?.letter ?? 'incomplete'}.`,
  );
  return EXIT.ok;
}

interface GateAnswer {
  verdict?: unknown;
  reasons?: unknown;
  grade?: { letter?: string | null };
  risk?: { risk?: { level?: unknown; score?: unknown; missing?: unknown } } | null;
  /** What the server posted itself; `null` when it posted nothing. */
  github?: unknown;
}

/** "Change risk: high (50 points)." — read defensively, and left out when the answer has none. */
function riskLine(answer: GateAnswer | null): string | null {
  const risk = answer?.risk?.risk;
  if (typeof risk?.level !== 'string' || typeof risk.score !== 'number') return null;
  const missing = Array.isArray(risk.missing) ? risk.missing.map(String) : [];
  const gap = missing.length === 0 ? '' : `; not measured: ${missing.join(', ')}`;
  return `Change risk: ${risk.level} (${String(risk.score)} points)${gap}.`;
}

/** `--post`: the server's rendering, posted with the job's own token. Never changes the exit. */
async function post(
  io: Io,
  forge: { kind: 'github'; target: GitHubTarget } | { kind: 'gitlab'; target: GitLabTarget },
  answer: GateAnswer,
  pullRequest: number | undefined,
): Promise<void> {
  if (answer.github !== null && answer.github !== undefined) {
    io.out('The server posted to GitHub itself; nothing to post from here.');
    return;
  }
  const payload = payloadOf(answer);
  if (payload === null) {
    io.out('The server sent nothing to post; this install may predate --post.');
    return;
  }
  const lines =
    forge.kind === 'github'
      ? await postToGitHub(io.fetch, forge.target, payload, pullRequest)
      : await postToGitLab(io.fetch, forge.target, payload, pullRequest);
  for (const line of lines) io.out(line);
}

/** Where `--post` writes: GitLab inside a GitLab CI job, GitHub everywhere else. */
function forgeOf(io: Io) {
  return isGitLabCi(io.env)
    ? { kind: 'gitlab' as const, target: gitlabTarget(io.env) }
    : { kind: 'github' as const, target: githubTarget(io.env) };
}

/** What the gate is asked: a scan-only job says it sends no tests (`--allow-no-tests`). */
function gateBody(
  branch: string,
  commit: string,
  pullRequest: number | undefined,
  switches: ReadonlySet<string>,
) {
  return {
    branch,
    commit,
    ...(pullRequest === undefined ? {} : { pullRequest }),
    ...(switches.has('allow-no-tests') ? { allowNoTests: true } : {}),
  };
}

/**
 * @param {readonly string[]} argv
 * @param {Io} io
 * @returns {{ branch: string, commit: string, pullRequest: number | undefined, switches: ReadonlySet<string>, forge: { kind: 'github', target: GitHubTarget } | { kind: 'gitlab', target: GitLabTarget } | null, destination: ReturnType<typeof target> }}
 */
function gateInputs(argv: readonly string[], io: Io) {
  const parsed = parseOptions(argv, {
    values: ['project', 'branch', 'commit', 'pr'],
    switches: ['post', 'allow-no-tests'],
  });
  const branch = branchOf(io, optional(parsed, 'branch'));
  const commit = commitOf(io, optional(parsed, 'commit'));
  if (branch === undefined || branch === '') throw usage('--branch is required');
  if (commit === undefined) throw usage('--commit is required');
  const pullRequest =
    pullRequestOf(optional(parsed, 'pr')) ??
    (isGitLabCi(io.env) ? mergeRequestOf(io.env) : undefined);
  // Checked before the gate is asked, so a job missing its forge token says so at once.
  const forge = parsed.switches.has('post') ? forgeOf(io) : null;
  const destination = target(io, parsed);
  return { branch, commit, pullRequest, switches: parsed.switches, forge, destination };
}

/** @param {Io} io @param {GateAnswer} answer @param {string} branch @param {string[]} reasons */
function emitGate(io: Io, answer: GateAnswer, branch: string, reasons: string[]): void {
  io.out(`Gate ${answer.verdict} on ${branch} — grade ${answer.grade?.letter ?? 'incomplete'}.`);
  const risk = riskLine(answer);
  if (risk !== null) io.out(risk);
  for (const reason of reasons) io.out(`- ${reason}`);
}

/** `lupin gate --branch <b> --commit <sha> [--pr <n>] [--post] [--allow-no-tests]` — exits 1 when the gate fails. */
export async function gate(argv: readonly string[], io: Io): Promise<ExitCode> {
  const { branch, commit, pullRequest, switches, forge, destination } = gateInputs(argv, io);
  const answer = (await send(
    io.fetch,
    destination,
    projectUrl(destination, '/health/gate/report'),
    {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify(gateBody(branch, commit, pullRequest, switches)),
    },
  )) as GateAnswer | null;
  const reasons = Array.isArray(answer?.reasons) ? answer.reasons.map(String) : [];
  if (answer?.verdict !== 'passed' && answer?.verdict !== 'failed') {
    throw new CliError('The server answered without a gate verdict.', EXIT.refused);
  }
  emitGate(io, answer, branch, reasons);
  if (forge !== null) await post(io, forge, answer, pullRequest);
  return answer.verdict === 'passed' ? EXIT.ok : EXIT.gateFailed;
}

/** `lupin deploy --environment <e> --status success|failure [--sha --id --url --created-at --rollback --hotfix]` */
export async function deploy(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, {
    values: ['project', 'environment', 'status', 'sha', 'id', 'url', 'created-at'],
    switches: ['rollback', 'hotfix', 'unplanned'],
  });
  const environment = required(parsed, 'environment');
  const status = required(parsed, 'status');
  if (status !== 'success' && status !== 'failure') throw usage('--status is success or failure');
  const sha = commitOf(io, optional(parsed, 'sha'));
  const createdAt = optional(parsed, 'created-at') ?? io.now().toISOString();
  if (Number.isNaN(Date.parse(createdAt)))
    throw usage(`--created-at is an ISO-8601 time: ${createdAt}`);
  const externalId =
    optional(parsed, 'id') ??
    (io.env['GITHUB_RUN_ID'] === undefined
      ? `${environment}-${sha ?? createdAt}`
      : `${environment}-${io.env['GITHUB_RUN_ID']}-${io.env['GITHUB_RUN_ATTEMPT'] ?? '1'}`);
  const body = {
    externalId: externalId.slice(0, 200),
    environment,
    status,
    createdAt,
    ...(sha === undefined ? {} : { sha }),
    ...(optional(parsed, 'url') === undefined ? {} : { url: optional(parsed, 'url') }),
    ...Object.fromEntries([...parsed.switches].map((name) => [name, true])),
  };
  const destination = target(io, parsed);
  answerObject(
    await send(io.fetch, destination, projectUrl(destination, '/delivery/deployments'), {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify(body),
    }),
    'The deployment record',
  );
  io.out(`Recorded a ${status} deployment to ${environment} (${body.externalId}).`);
  return EXIT.ok;
}

/** `lupin agent-config [--branch --commit --dir]` — sends the agent files under the directory. */
export async function agentConfig(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, { values: ['project', 'branch', 'commit', 'dir'] });
  const branch = branchOf(io, optional(parsed, 'branch'));
  if (branch === undefined || branch === '') throw usage('--branch is required');
  const commit = commitOf(io, optional(parsed, 'commit'));
  const destination = target(io, parsed);
  const { files, skipped } = await collectAgentConfig(
    path.resolve(io.cwd, optional(parsed, 'dir') ?? '.'),
  );
  for (const file of skipped) io.out(`Skipped ${file}: over the size or file limit.`);
  const result = answerObject(
    await send(io.fetch, destination, projectUrl(destination, '/health/agent-config'), {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify({ branch, ...(commit === undefined ? {} : { commit }), files }),
    }),
    'The agent-config scan',
  ) as { findings?: unknown; mcpServers?: unknown };
  io.out(
    `Sent ${String(files.length)} agent-config file(s): ${String(result?.findings ?? 0)} finding(s), ${String(result?.mcpServers ?? 0)} MCP server(s).`,
  );
  return EXIT.ok;
}

/**
 * `lupin test-hygiene [--branch --commit --dir --heuristics]` — sends the test and CI files
 * under the directory. The scan is opt-in evidence: it lands in the test-effectiveness
 * dimension, whose default weight is `0`.
 */
export async function testHygiene(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, {
    values: ['project', 'branch', 'commit', 'dir'],
    switches: ['heuristics'],
  });
  const branch = branchOf(io, optional(parsed, 'branch'));
  const commit = commitOf(io, optional(parsed, 'commit'));
  const destination = target(io, parsed);
  const { files, skipped } = await collectTestHygiene(
    path.resolve(io.cwd, optional(parsed, 'dir') ?? '.'),
  );
  for (const file of skipped) io.out(`Skipped ${file}: over the size or file limit.`);
  const result = answerObject(
    await send(
      io.fetch,
      destination,
      projectUrl(destination, '/health/test-hygiene', {
        ...(parsed.switches.has('heuristics') ? { heuristics: 'true' } : {}),
      }),
      {
        method: 'POST',
        contentType: 'application/json',
        body: JSON.stringify({
          ...(branch === undefined ? {} : { branch }),
          ...(commit === undefined ? {} : { commit }),
          files,
        }),
      },
    ),
    'The test-hygiene scan',
  ) as unknown as {
    findings?: { new?: number; fixed?: number };
    truncated?: boolean;
    heuristics?: boolean;
  };
  const findings = result.findings?.new ?? 0;
  const truncated = result.truncated === true ? ' (truncated)' : '';
  io.out(
    `Sent ${String(files.length)} test-hygiene file(s): ${String(findings)} new finding(s)${truncated}.`,
  );
  return EXIT.ok;
}

/**
 * `lupin report --out <path> [--window 7d|release] [--branch <b>]` — saves the cockpit as one
 * HTML file: the snapshot to attach to a message or publish as a CI artifact.
 *
 * The page is rendered by the server, so this command carries no renderer and stays
 * dependency-free. The branch is the one the cockpit is about and not the one CI is building,
 * so it is read only from `--branch`: a pull request's branch has no history to compare.
 * Nothing is written unless the answer is a page, so a proxy's error page never lands in an
 * artifact that is then published as the report.
 */
export async function report(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, { values: ['project', 'out', 'window', 'branch'] });
  const out = required(parsed, 'out');
  const window = optional(parsed, 'window') ?? '7d';
  if (window !== '7d' && window !== 'release') throw usage('--window is 7d or release');
  const destination = target(io, parsed);
  const page = await send(
    io.fetch,
    destination,
    projectUrl(destination, '/cockpit/report.html', {
      window,
      branch: optional(parsed, 'branch'),
    }),
    { method: 'GET' },
  );
  if (typeof page !== 'string' || !/^<!doctype html/iu.test(page)) {
    throw new CliError('The server did not answer with a report page.', EXIT.refused);
  }
  const file = path.resolve(io.cwd, out);
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, page, 'utf8');
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new CliError(`Could not write ${out}: ${reason}`, EXIT.refused);
  }
  io.out(`Wrote the cockpit report to ${out} (${String(Buffer.byteLength(page, 'utf8'))} bytes).`);
  return EXIT.ok;
}
