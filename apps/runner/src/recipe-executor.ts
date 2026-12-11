import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import type { ToolRecipe } from '@lupin/shared-contracts';
import { imageProblem } from '@lupin/shared-contracts';
import {
  RunnerConfigurationError,
  contentType,
  type ExecutionArtifact,
  type ExecutionResult,
  type ExecutionStatus,
} from './execution.js';
import { artifactKind } from './artifact-kind.js';
import type { BackendMount, ExecutionBackend } from './backends/backend.js';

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
  signal: AbortSignal;
}

export async function executeRecipe(run: RecipeRun): Promise<ExecutionResult> {
  const problem = imageProblem(run.recipe, run.solo);
  if (problem !== null) throw new RunnerConfigurationError(problem);

  await mkdir(run.artifactsPath, { recursive: true });
  const mounts = run.recipe.mounts.map((mount) => ({
    source: mountSource(mount.source, run),
    target: mount.target,
    readOnly: mount.readOnly,
  }));
  const env = allowlisted(run.recipe.env, run.env ?? {});
  const result = await run.backend.run({
    argv: run.recipe.argv,
    ...(run.recipe.image === null ? {} : { image: run.recipe.image }),
    cwd: run.workspacePath,
    env,
    mounts,
    timeoutMs: run.timeoutMs ?? run.recipe.timeoutSec * 1000,
    signal: run.signal,
  });

  const report = await findReport(run.recipe, run.artifactsPath);
  const status = statusOf(run.recipe, result.exitCode, report);
  const stdoutPath = join(run.artifactsPath, 'stdout.log');
  const stderrPath = join(run.artifactsPath, 'stderr.log');
  const resultPath = join(run.artifactsPath, 'result.json');
  await writeFile(stdoutPath, result.stdout);
  await writeFile(stderrPath, result.stderr);
  await writeFile(
    resultPath,
    JSON.stringify(
      {
        recipe: run.recipe.id,
        jobId: run.jobId,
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

  return {
    status,
    resultPath: report ?? '',
    workspacePath: run.workspacePath,
    artifacts,
    stdout: result.stdout,
    stderr: result.stderr,
    ...(status === 'infra_failed'
      ? {
          error: {
            code: 'RUNNER_INFRA_FAILED',
            message:
              report === null
                ? `Recipe ${run.recipe.id} declared ${String(run.recipe.reportFormat)} but produced no report`
                : `Recipe ${run.recipe.id} exited with ${String(result.exitCode)}`,
          },
        }
      : {}),
  };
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
