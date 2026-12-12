import { constants } from 'node:fs';
import { chmod, mkdir, cp, glob, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { ToolRecipe } from '@lupin/shared-contracts';
import { TOOL_LIMIT_DEFAULTS, imageProblem } from '@lupin/shared-contracts';
import {
  RunnerConfigurationError,
  contentType,
  type ExecutionArtifact,
  type ExecutionResult,
  type ExecutionStatus,
} from './execution.js';
import { artifactKind } from './artifact-kind.js';
import type {
  BackendMount,
  BackendResult,
  BackendRunRequest,
  ExecutionBackend,
} from './backends/backend.js';

/**
 * The generic recipe executor (plan task 3.4).
 *
 * It knows a `ToolRecipe` and nothing about the tool: the image, argv, environment allowlist,
 * mounts, report location and timeout all come from the recipe, and the isolation comes from
 * the backend. A tool is added by adding a recipe row, never by adding a branch here.
 *
 * The report is not parsed here. The runner's boundary is an `ExecutionResult` — the artifact
 * and its kind — and the existing upload adapters turn that into a `RunResult`. Parsing in the
 * runner as well would be a second reader of the same document. A recipe that declares a
 * report format and produces no report is `infra_failed` with a sentence, never a passing run
 * with an invented empty suite; an exit-code-only tool is `passed`/`failed` with no tests.
 */

export interface RecipeRun {
  recipe: ToolRecipe;
  jobId: string;
  /** The checked-out repository, mounted read-only by a container backend. */
  workspacePath: string;
  /** Where the job may write its reports. */
  artifactsPath: string;
  /** A cache mount when the recipe names one. */
  cachePath?: string;
  backend: ExecutionBackend;
  /** Solo mode allows a tagged image; every other install requires a digest. */
  solo: boolean;
  /** The values for the recipe's allowlisted environment keys. */
  env?: Readonly<Record<string, string>>;
  /** Overrides the recipe timeout, for a job with a shorter deadline. */
  timeoutMs?: number;
  /** The detected project's own suite argv, overriding the recipe's declared suite. */
  suite?: readonly string[];
  signal: AbortSignal;
}

type SetupOutcome = { ok: true } | { ok: false; result: BackendResult };

interface PreparedRun {
  workspacePath: string;
  mounts: BackendMount[];
  env: Readonly<Record<string, string>>;
  limits: NonNullable<BackendRunRequest['limits']>;
  timeoutMs: number;
}

export async function executeRecipe(run: RecipeRun): Promise<ExecutionResult> {
  const problem = imageProblem(run.recipe, run.solo);
  if (problem !== null) throw new RunnerConfigurationError(problem);

  await mkdir(run.artifactsPath, { recursive: true });
  const prepared = await prepare(run);
  const setup = await ensureSetup(run, prepared);
  const result = setup.ok ? await runMain(run, prepared) : setup.result;
  const report = setup.ok ? await findReport(run.recipe, run.artifactsPath) : null;
  const status = setup.ok ? statusOf(run.recipe, result.exitCode, report) : 'infra_failed';
  const artifacts = await writeEvidence(run, result, status, report);

  return {
    status,
    resultPath: report ?? '',
    workspacePath: prepared.workspacePath,
    artifacts,
    stdout: result.stdout,
    stderr: result.stderr,
    ...(failureError(run, setup.ok, result, report) ?? {}),
  };
}

async function prepare(run: RecipeRun): Promise<PreparedRun> {
  const workspacePath = await prepareWorkspace(run);
  return {
    workspacePath,
    mounts: resolveMounts(run, workspacePath),
    env: allowlisted(run.recipe.env, run.env ?? {}),
    limits: run.recipe.limits ?? TOOL_LIMIT_DEFAULTS,
    timeoutMs: run.timeoutMs ?? run.recipe.timeoutSec * 1000,
  };
}

function runMain(run: RecipeRun, prepared: PreparedRun): Promise<BackendResult> {
  return run.backend.run({
    argv: suiteArgv(run),
    ...(run.recipe.image === null ? {} : { image: run.recipe.image }),
    ...(run.recipe.entrypoint === undefined ? {} : { entrypoint: run.recipe.entrypoint }),
    cwd: prepared.workspacePath,
    env: prepared.env,
    mounts: prepared.mounts,
    limits: prepared.limits,
    network: run.recipe.network,
    workspaceMode: run.recipe.workspace,
    timeoutMs: prepared.timeoutMs,
    signal: run.signal,
  });
}

/**
 * Writes one evidence file, refusing to follow a name that already exists.
 *
 * The directory may be a job's output directory, not the fresh one this executor made, so a
 * symlink planted under a fixed name (`stdout.log`) would otherwise redirect the write. The
 * name is removed first and then created exclusively, for this user alone.
 */
async function writeEvidenceFile(path: string, data: string): Promise<void> {
  await rm(path, { force: true });
  await writeFile(path, data, {
    flag: constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
    mode: 0o600,
  });
}

/** The logs, the result summary, and every artifact descriptor the runner will upload. */
async function writeEvidence(
  run: RecipeRun,
  result: BackendResult,
  status: ExecutionStatus,
  report: string | null,
): Promise<ExecutionArtifact[]> {
  const stdoutPath = join(run.artifactsPath, 'stdout.log');
  const stderrPath = join(run.artifactsPath, 'stderr.log');
  const resultPath = join(run.artifactsPath, 'result.json');
  await writeEvidenceFile(stdoutPath, result.stdout);
  await writeEvidenceFile(stderrPath, result.stderr);
  await writeEvidenceFile(
    resultPath,
    JSON.stringify(
      {
        recipe: run.recipe.id,
        jobId: run.jobId,
        version: run.recipe.version ?? null,
        workspaceMode: run.recipe.workspace,
        exitCode: result.exitCode,
        status,
        reportFormat: run.recipe.reportFormat,
        report,
      },
      null,
      2,
    ),
  );
  const artifacts: ExecutionArtifact[] = [];
  for (const artifactPath of [report, stdoutPath, stderrPath, resultPath]) {
    if (artifactPath !== null) artifacts.push(await artifactFor(artifactPath, run.artifactsPath));
  }
  return artifacts;
}

/** The one error a run carries, when it carries one. */
function failureError(
  run: RecipeRun,
  setupOk: boolean,
  result: BackendResult,
  report: string | null,
): { error: { code: 'RUNNER_INFRA_FAILED'; message: string } } | undefined {
  if (setupOk && report !== null) return undefined;
  if (!setupOk) {
    return {
      error: {
        code: 'RUNNER_INFRA_FAILED',
        message: `Recipe ${run.recipe.id} setup exited with ${String(result.exitCode)}`,
      },
    };
  }
  return {
    error: {
      code: 'RUNNER_INFRA_FAILED',
      message:
        report === null
          ? `Recipe ${run.recipe.id} declared ${String(run.recipe.reportFormat)} but produced no report`
          : `Recipe ${run.recipe.id} exited with ${String(result.exitCode)}`,
    },
  };
}

/** A per-job copy by default; the checked-out repository itself only when told to. */
async function prepareWorkspace(run: RecipeRun): Promise<string> {
  if (run.recipe.workspace === 'readonly') return run.workspacePath;
  const root = await mkdtemp(join(tmpdir(), 'lupin-job-'));
  const copy = join(root, 'workspace');
  await cp(run.workspacePath, copy, { recursive: true });
  // `mkdtemp` makes the root 0700. The container runs as uid 65532, so the directory it is
  // handed must be traversable by that user or every mount is unreadable to the job.
  await chmod(copy, 0o755);
  return copy;
}

/**
 * The mounts for the run, with the workspace's writability decided by `workspace`, and an
 * implicit cache mount when a setup needs one and the recipe did not declare it.
 */
function resolveMounts(run: RecipeRun, workspacePath: string): BackendMount[] {
  const mounts = run.recipe.mounts.map((mount) => ({
    source: mount.source === 'workspace' ? workspacePath : mountSource(mount.source, run),
    target: mount.target,
    readOnly: mount.source === 'workspace' ? run.recipe.workspace === 'readonly' : mount.readOnly,
  }));
  if (run.cachePath !== undefined && !run.recipe.mounts.some((mount) => mount.source === 'cache')) {
    mounts.push({ source: run.cachePath, target: '/cache', readOnly: false });
  }
  return mounts;
}

/** The argv the run uses: a project override, then the recipe's suite, then its argv. */
function suiteArgv(run: RecipeRun): readonly string[] {
  return run.suite ?? run.recipe.suite ?? run.recipe.argv;
}

/**
 * Runs the setup once per cache key. A setup that would need the network runs in
 * `egress-allowlist`; it may write only to `/cache`, so every other mount is read-only.
 */
async function ensureSetup(run: RecipeRun, prepared: PreparedRun): Promise<SetupOutcome> {
  const argv = run.recipe.setup;
  if (argv === undefined) return { ok: true };
  if (run.recipe.backend === 'host') {
    throw new RunnerConfigurationError(
      `Recipe ${run.recipe.id} declares setup, which needs the container backend to keep writes inside /cache`,
    );
  }
  const cachePath = run.cachePath;
  if (cachePath === undefined) {
    throw new RunnerConfigurationError(
      `Recipe ${run.recipe.id} declares setup but no cache path was given`,
    );
  }
  await mkdir(cachePath, { recursive: true });
  const marker = join(
    cachePath,
    `.setup-${await cacheKeyHash(run.recipe.cacheKey, run.workspacePath)}`,
  );
  if (await isFile(marker)) return { ok: true };

  const setupMounts = prepared.mounts.map((mount) => ({
    ...mount,
    readOnly: mount.source !== cachePath,
  }));
  const result = await run.backend.run({
    argv,
    ...(run.recipe.image === null ? {} : { image: run.recipe.image }),
    ...(run.recipe.entrypoint === undefined ? {} : { entrypoint: run.recipe.entrypoint }),
    cwd: prepared.workspacePath,
    env: prepared.env,
    mounts: setupMounts,
    limits: prepared.limits,
    network: 'egress-allowlist',
    workspaceMode: 'readonly',
    timeoutMs: prepared.timeoutMs,
    signal: run.signal,
  });
  if (result.exitCode !== 0) return { ok: false, result };
  await writeFile(marker, new Date().toISOString());
  return { ok: true };
}

/** The digest of the key files, so a changed lockfile is a cache miss and a hit is reused. */
async function cacheKeyHash(patterns: readonly string[], workspace: string): Promise<string> {
  const hash = createHash('sha256');
  const files: string[] = [];
  for (const pattern of patterns) {
    for await (const file of glob(pattern, { cwd: workspace })) files.push(file);
  }
  files.sort();
  for (const file of files) {
    hash.update(file);
    try {
      hash.update(await readFile(join(workspace, file)));
    } catch {
      hash.update('<missing>');
    }
  }
  return hash.digest('hex').slice(0, 16);
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** The artifact record the upload path expects: digest, size, kind, name and media type. */
async function artifactFor(path: string, root: string): Promise<ExecutionArtifact> {
  const bytes = await readFile(path);
  return {
    path,
    digest: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.byteLength,
    kind: artifactKind(path),
    name: relative(root, path).replaceAll('\\', '/'),
    contentType: contentType(path),
  };
}

/** The value the mount's source name resolves to for this job. */
function mountSource(source: 'workspace' | 'cache' | 'artifacts', run: RecipeRun): string {
  if (source === 'workspace') return run.workspacePath;
  if (source === 'artifacts') return run.artifactsPath;
  if (run.cachePath === undefined) {
    throw new RunnerConfigurationError(
      `Recipe ${run.recipe.id} mounts a cache but no cache path was given`,
    );
  }
  return run.cachePath;
}

/** The recipe's allowlist, with only the keys the job actually supplied. */
function allowlisted(
  keys: readonly string[],
  values: Readonly<Record<string, string>>,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of keys) {
    const value = values[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

/**
 * The report a recipe promised, or `null`.
 *
 * A recipe's globs name the report inside its artifacts mount (`/out/k6.json`); the mount is
 * the job's artifacts directory, so the only part that matters here is the filename. A report
 * format with no file is not a pass: see `statusOf`.
 */
async function findReport(recipe: ToolRecipe, artifactsPath: string): Promise<string | null> {
  if (recipe.reportFormat === null) return null;
  for (const glob of recipe.reportGlobs) {
    const file = join(artifactsPath, glob.replace(/^\/out\//u, '').replace(/^\/+/u, ''));
    try {
      const info = await stat(file);
      if (info.isFile()) return file;
    } catch {
      // Try the next glob; the missing report is handled once, by the status.
    }
  }
  return null;
}

function statusOf(
  recipe: ToolRecipe,
  exitCode: number | null,
  report: string | null,
): ExecutionStatus {
  if (recipe.reportFormat !== null && report === null) return 'infra_failed';
  if (exitCode === 0) return 'passed';
  if (exitCode === null) return 'infra_failed';
  return 'failed';
}

/** Read a report's bytes when a caller needs the adapter path (used by the upload tests). */
export async function reportBytes(path: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path));
}
