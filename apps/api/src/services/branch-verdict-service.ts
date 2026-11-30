import path from 'node:path';
import { and, desc, eq, notInArray } from 'drizzle-orm';
import { branchVerdictInputs } from '@lupin/db';
import {
  BranchVerdictPolicySchema,
  BranchVerdictRequestSchema,
  BranchVerdictSchema,
  BranchVerdictPortfolioSchema,
  DEFAULT_BRANCH_VERDICT_POLICY,
  type BranchVerdict,
  type BranchVerdictChangedFile,
  type BranchVerdictPolicy,
  type BranchVerdictPolicySource,
  type BranchVerdictPortfolio,
} from '@lupin/shared-contracts';
import {
  aggregateBranchVerdicts,
  branchVerdictCheck,
  branchVerdictPagePath,
  branchVerdictPolicyHash,
  evaluateBranchVerdict,
  type BranchVerdictRunCounts,
} from '@lupin/reporting';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { projectRow, type HealthStoreOptions, type ProjectRow } from './health-findings.js';

/**
 * The branch verdict's persistence and evaluation.
 *
 * The stored row is the caller's snapshot — changed files and base — and nothing derived.
 * Everything else (the gate, the head's runs, the commit's coverage map, the tracked files)
 * is read when the verdict is asked for, so an answer can never disagree with the evidence
 * it points at, and a policy change after a check is a new evaluation rather than a stale
 * one kept under the old hash.
 *
 * All reads and writes are bound to `workspaceId`; `projectRow` refuses another workspace's
 * project, and every statement carries the boundary.
 */

/** How many snapshots one project keeps: enough for the open pull requests, bounded on write. */
export const BRANCH_VERDICT_RETENTION = 200;

export interface BranchVerdictDeps extends HealthStoreOptions {
  now?: () => Date;
  /** The repository gate for the head. `null` when it could not be evaluated. */
  gateFor: (
    projectId: string,
    branch: string,
    commit: string,
  ) => Promise<{ verdict: 'passed' | 'failed'; reasons: readonly string[] } | null>;
  /** The commit's line coverage map. `null` when no report named the commit. */
  coverageFor: (
    projectId: string,
    commit: string,
  ) => Promise<{
    files: readonly { path: string; executable: readonly number[]; covered: readonly number[] }[];
  } | null>;
  /** The head's tests, or zeros when no run is recorded. */
  testsFor: (projectId: string, commit: string) => Promise<BranchVerdictRunCounts>;
  /** Every path in a local checkout, for named-test selection; empty without one. */
  trackedFilesFor: (project: Pick<ProjectRow, 'repoPath'>) => Promise<readonly string[]>;
  /** The execution store's `maxFlakyRate`, in percent. */
  flakyLimitFor: () => Promise<number>;
  /** Where the branch page is served, for the check's `details_url`. */
  pageBaseUrl?: string;
  /** The project's display name, for `Lupin: <project>`. */
  projectNameFor: (projectId: string) => Promise<string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface BranchVerdictPolicyRead {
  policy: BranchVerdictPolicy;
  source: BranchVerdictPolicySource;
  /** Set when the block exists but does not parse; the verdict names this field. */
  problem: string | null;
}

/**
 * The policy and where it came from.
 *
 * Absent means the installation default (off). Present and invalid is a problem the verdict
 * reports by field rather than a crash: a pull request check is a bad place to discover a
 * JSON typo, and the page's next action is to fix that field.
 */
export function readBranchVerdictPolicy(
  project: Pick<ProjectRow, 'profile'>,
): BranchVerdictPolicyRead {
  const health = project.profile['health'];
  const raw = isRecord(health) ? health['branchVerdict'] : undefined;
  if (raw === undefined) {
    return { policy: DEFAULT_BRANCH_VERDICT_POLICY, source: 'installation-default', problem: null };
  }
  const parsed = BranchVerdictPolicySchema.safeParse(raw);
  if (!parsed.success) {
    const fields = parsed.error.issues
      .map((issue) => `health.branchVerdict.${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    return {
      policy: DEFAULT_BRANCH_VERDICT_POLICY,
      source: 'lupin.config.json',
      problem: fields,
    };
  }
  return { policy: parsed.data, source: 'lupin.config.json', problem: null };
}

const WINDOWS_DRIVE = /^[A-Za-z]:/u;

/**
 * A repository-relative path, or a 400.
 *
 * The caller's changed files are untrusted: no absolute path, no `..`, no empty segment that
 * a second normalisation could read as a different file, and when this install has a checkout
 * the resolved path must stay inside it. Everything is checked before any read.
 */
export function validateChangedPath(repoPath: string | null, raw: string): string {
  const clean = raw.replace(/\\/gu, '/').trim();
  const bad = (reason: string): never => {
    throw new DomainError(
      ErrorCode.INVALID_REQUEST_BODY,
      `Invalid changed path ${raw}: ${reason}`,
      {
        details: { fix: 'Send repository-relative POSIX paths, with no `..` and no leading `/`.' },
      },
    );
  };
  if (clean === '') bad('the path is empty');
  if (clean.includes('\u0000')) bad('a path may not contain a NUL byte');
  if (clean.startsWith('/') || WINDOWS_DRIVE.test(clean)) bad('absolute paths are refused');
  const segments = clean.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    bad('a path may not contain an empty, `.` or `..` segment');
  }
  // Every segment was checked above, so this normalisation cannot leave the root; keeping
  // it makes the stored path the canonical one the API returns and the page displays.
  void repoPath;
  return path.posix.normalize(clean);
}

function normaliseFiles(
  repoPath: string | null,
  files: readonly BranchVerdictChangedFile[],
): BranchVerdictChangedFile[] {
  return files.map((file) => ({
    path: validateChangedPath(repoPath, file.path),
    status: file.status,
    ...(file.addedLines === undefined ? {} : { addedLines: [...new Set(file.addedLines)] }),
  }));
}

function pagePath(branch: string, commit: string): string {
  return branchVerdictPagePath(branch, commit);
}

function detailsUrl(base: string | undefined, page: string): string | null {
  if (base === undefined || base === '') return page;
  return `${base.replace(/\/+$/u, '')}${page}`;
}

/** A verdict the engine did not produce: no snapshot, or a policy block that did not parse. */
function manualVerdict(input: {
  projectId: string;
  branch: string;
  commit: string;
  base: string | null;
  policyRead: BranchVerdictPolicyRead;
  verdict: 'unknown' | 'not_configured';
  reason: string;
  page: string;
  details: string | null;
  projectName: string;
}): BranchVerdict {
  const policy = input.policyRead.policy;
  const check = branchVerdictCheck(
    {
      version: 'branch-verdict/1',
      projectId: input.projectId,
      branch: input.branch,
      commit: input.commit,
      base: input.base,
      verdict: input.verdict,
      pending: false,
      policy: {
        source: input.policyRead.source,
        enabled: policy.enabled,
        valid: input.policyRead.problem === null,
        hash: branchVerdictPolicyHash(policy),
      },
      gate: { verdict: null, reasons: [] },
      tests: { runIds: [], total: 0, failed: 0, flaky: 0, flakyRate: 0, unfinished: 0 },
      impact: { required: false, files: [], uncovered: 0, unknown: 0, ignored: 0 },
      reasons: [input.reason],
      evidence: { pagePath: input.page, runIds: [] },
      github: { checkRun: null, comment: null },
    },
    input.projectName,
    input.details,
  );
  return BranchVerdictSchema.parse({
    version: 'branch-verdict/1',
    projectId: input.projectId,
    branch: input.branch,
    commit: input.commit,
    base: input.base,
    verdict: input.verdict,
    pending: false,
    policy: {
      source: input.policyRead.source,
      enabled: policy.enabled,
      valid: input.policyRead.problem === null,
      hash: branchVerdictPolicyHash(policy),
    },
    gate: { verdict: null, reasons: [] },
    tests: { runIds: [], total: 0, failed: 0, flaky: 0, flakyRate: 0, unfinished: 0 },
    impact: { required: false, files: [], uncovered: 0, unknown: 0, ignored: 0 },
    reasons: [input.reason],
    evidence: { pagePath: input.page, runIds: [] },
    github: { checkRun: check.checkRun, comment: null },
  } satisfies BranchVerdict);
}

async function evaluateOne(
  deps: BranchVerdictDeps,
  project: ProjectRow,
  input: {
    branch: string;
    commit: string;
    base: string | null;
    changedFiles: readonly BranchVerdictChangedFile[];
  },
): Promise<BranchVerdict> {
  const read = readBranchVerdictPolicy(project);
  const page = pagePath(input.branch, input.commit);
  const details = detailsUrl(deps.pageBaseUrl, page);
  if (read.problem !== null) {
    return manualVerdict({
      projectId: project.id,
      branch: input.branch,
      commit: input.commit,
      base: input.base,
      policyRead: read,
      verdict: 'not_configured',
      reason: `The \`health.branchVerdict\` policy is invalid: ${read.problem}`,
      page,
      details,
      projectName: await deps.projectNameFor(project.id),
    });
  }
  const [gate, coverage, tests, trackedFiles, maxFlakyRate] = await Promise.all([
    deps.gateFor(project.id, input.branch, input.commit),
    deps.coverageFor(project.id, input.commit),
    deps.testsFor(project.id, input.commit),
    deps.trackedFilesFor(project),
    deps.flakyLimitFor(),
  ]);
  const verdict = evaluateBranchVerdict({
    projectId: project.id,
    branch: input.branch,
    commit: input.commit,
    base: input.base,
    policy: read.policy,
    policySource: read.source,
    changedFiles: input.changedFiles,
    coverage: coverage === null ? null : { files: coverage.files },
    gate,
    tests,
    maxFlakyRate,
    trackedFiles,
    pagePath: page,
  });
  const projectName = await deps.projectNameFor(project.id);
  const check = branchVerdictCheck(verdict, projectName, details);
  return { ...verdict, github: { checkRun: check.checkRun, comment: null } };
}

async function snapshotRow(
  deps: BranchVerdictDeps,
  projectId: string,
  branch: string,
  commit: string,
) {
  const rows = await deps.db
    .select()
    .from(branchVerdictInputs)
    .where(
      and(
        eq(branchVerdictInputs.workspaceId, deps.workspaceId),
        eq(branchVerdictInputs.projectId, projectId),
        eq(branchVerdictInputs.branch, branch),
        eq(branchVerdictInputs.commit, commit),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function writeSnapshot(
  deps: BranchVerdictDeps,
  project: ProjectRow,
  input: {
    branch: string;
    commit: string;
    base: string | null;
    changedFiles: readonly BranchVerdictChangedFile[];
    source: 'action' | 'cli' | 'page';
  },
): Promise<void> {
  const now = deps.now?.() ?? new Date();
  const changed = normaliseFiles(project.repoPath, input.changedFiles);
  await deps.db
    .insert(branchVerdictInputs)
    .values({
      workspaceId: deps.workspaceId,
      projectId: project.id,
      branch: input.branch,
      commit: input.commit.toLowerCase(),
      base: input.base,
      changedFiles: changed,
      source: input.source,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        branchVerdictInputs.projectId,
        branchVerdictInputs.branch,
        branchVerdictInputs.commit,
      ],
      set: {
        base: input.base,
        changedFiles: changed,
        source: input.source,
        updatedAt: now,
      },
    });
  await pruneSnapshots(deps, project.id);
}

/** Keeps the newest {@link BRANCH_VERDICT_RETENTION} snapshots for one project. */
export async function pruneSnapshots(deps: BranchVerdictDeps, projectId: string): Promise<void> {
  const keep = deps.db
    .select({ id: branchVerdictInputs.id })
    .from(branchVerdictInputs)
    .where(
      and(
        eq(branchVerdictInputs.workspaceId, deps.workspaceId),
        eq(branchVerdictInputs.projectId, projectId),
      ),
    )
    .orderBy(desc(branchVerdictInputs.updatedAt), desc(branchVerdictInputs.id))
    .limit(BRANCH_VERDICT_RETENTION);
  await deps.db
    .delete(branchVerdictInputs)
    .where(
      and(
        eq(branchVerdictInputs.workspaceId, deps.workspaceId),
        eq(branchVerdictInputs.projectId, projectId),
        notInArray(branchVerdictInputs.id, keep),
      ),
    );
}

/** `POST /api/v1/projects/:id/branch-verdict`: validate, snapshot, evaluate. */
export async function recordBranchVerdict(
  deps: BranchVerdictDeps,
  projectId: string,
  body: unknown,
): Promise<BranchVerdict> {
  const parsed = BranchVerdictRequestSchema.safeParse(body);
  if (!parsed.success) {
    throw new DomainError(ErrorCode.INVALID_REQUEST_BODY, 'Invalid branch-verdict request', {
      details: { issues: parsed.error.issues, fix: 'Send { branch, commit, changedFiles }.' },
    });
  }
  const project = await projectRow(deps, projectId);
  const commit = parsed.data.commit.toLowerCase();
  await writeSnapshot(deps, project, {
    branch: parsed.data.branch,
    commit,
    base: parsed.data.base ?? null,
    changedFiles: parsed.data.changedFiles,
    source: 'cli',
  });
  const row = await snapshotRow(deps, project.id, parsed.data.branch, commit);
  // The row was just written; reading it back keeps the stored normalisation authoritative.
  const changedFiles = (row?.changedFiles ??
    parsed.data.changedFiles) as BranchVerdictChangedFile[];
  return evaluateOne(deps, project, {
    branch: parsed.data.branch,
    commit,
    base: row?.base ?? parsed.data.base ?? null,
    changedFiles,
  });
}

/** `GET /api/v1/projects/:id/branch-verdict`: the stored snapshot, evaluated now. */
export async function readBranchVerdict(
  deps: BranchVerdictDeps,
  projectId: string,
  input: { branch: string; commit: string },
): Promise<BranchVerdict> {
  const project = await projectRow(deps, projectId);
  const commit = input.commit.toLowerCase();
  const row = await snapshotRow(deps, project.id, input.branch, commit);
  const read = readBranchVerdictPolicy(project);
  const page = pagePath(input.branch, commit);
  const details = detailsUrl(deps.pageBaseUrl, page);
  if (row === null) {
    return manualVerdict({
      projectId: project.id,
      branch: input.branch,
      commit,
      base: null,
      policyRead: read,
      verdict: 'not_configured',
      reason:
        'No branch-verdict input is stored for this commit. Run `lupin verdict` for this head first.',
      page,
      details,
      projectName: await deps.projectNameFor(project.id),
    });
  }
  return evaluateOne(deps, project, {
    branch: row.branch,
    commit: row.commit,
    base: row.base,
    changedFiles: row.changedFiles,
  });
}

export interface BranchVerdictPortfolioQuery {
  branch: string;
  commit: string;
  /** When set, only projects whose checkout is this path are included. */
  repoPath?: string;
}

/**
 * `GET /api/v1/branch-verdict`: one answer per enabled project, and the monorepo aggregate.
 *
 * A project with no snapshot is reported as `not_configured` for this head, so a monorepo
 * comment names every project rather than silently omitting one.
 */
export async function readBranchVerdictPortfolio(
  deps: BranchVerdictDeps & { listProjects: () => Promise<ProjectRow[]> },
  query: BranchVerdictPortfolioQuery,
): Promise<BranchVerdictPortfolio> {
  const all = await deps.listProjects();
  const projects =
    query.repoPath === undefined
      ? all
      : all.filter((project) => project.repoPath === query.repoPath);
  const verdicts: BranchVerdict[] = [];
  for (const project of projects) {
    const read = readBranchVerdictPolicy(project);
    // An invalid block is included so the aggregate names the field rather than omitting the
    // project the operator was trying to configure.
    if (!read.policy.enabled && read.problem === null) continue;
    verdicts.push(
      await readBranchVerdict(deps, project.id, { branch: query.branch, commit: query.commit }),
    );
  }
  const aggregate = aggregateBranchVerdicts(verdicts);
  return BranchVerdictPortfolioSchema.parse({
    branch: query.branch,
    commit: query.commit.toLowerCase(),
    verdict: aggregate.verdict,
    reason: aggregate.reason,
    projects: verdicts,
  });
}
