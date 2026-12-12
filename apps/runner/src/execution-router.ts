import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TOOL_RECIPES, type ToolRecipe } from '@lupin/shared-contracts';
import type { GenericCommand } from './generic-spawn.js';
import { selectBackend, type ExecutionBackend } from './backends/backend.js';
import { HostBackend } from './backends/host-backend.js';
import {
  RunnerConfigurationError,
  type ExecutionContext,
  type ExecutionProvider,
  type ExecutionResult,
} from './execution.js';
import { executeRecipe } from './recipe-executor.js';

/**
 * Chooses the executor for a job, from the shape of the job itself.
 *
 * Five modes, one seam. `PlaywrightExecutionAdapter` drives a browser suite with an
 * allowlist of projects and target origins; `GenericSpawnAdapter` runs a declared
 * argv in a registered repository; `K6ExecutionAdapter` runs one bounded load script;
 * `ApiExecutionAdapter` runs a named Bruno collection; `ZapExecutionAdapter` runs one ZAP
 * baseline scan. Which one runs is decided by **which
 * keys the job's `configuration` carries** (`command`, `playwrightProject`, `k6`,
 * `apiCollection`, `zap`) and there is no fallback: a job declaring two of them is a
 * configuration failure, not something to guess at.
 *
 * Guessing would be the dangerous failure. A job that arrived with a malformed
 * command and fell back to "run Playwright" would execute the wrong suite against
 * the wrong target and report it as the operator's intent.
 */
export class RoutingExecutionAdapter implements ExecutionProvider {
  constructor(
    private readonly generic: ExecutionProvider,
    private readonly playwright: ExecutionProvider,
    private readonly k6: ExecutionProvider,
    private readonly api?: ExecutionProvider,
    private readonly zap?: ExecutionProvider,
    /**
     * The backends this runner has. A job that names a backend this runner lacks is refused
     * rather than run somewhere weaker.
     */
    private readonly backends: readonly ExecutionBackend[] = [new HostBackend()],
    /** The recipes this runner carries, and whether a tagged image is allowed. */
    private readonly recipeOptions: {
      readonly recipes?: readonly ToolRecipe[];
      readonly solo?: boolean;
    } = {},
  ) {}

  async execute(context: ExecutionContext): Promise<ExecutionResult> {
    if (context.recipeId !== undefined) return this.executeRecipe(context);
    // Selection is by recipe, not by guessing: a backend the runner lacks is a configuration
    // failure before a single mode is chosen.
    selectBackend(context.backend, this.backends);
    const command = (context as { command?: GenericCommand }).command;
    const modes = [
      command,
      context.playwrightProject,
      context.k6,
      context.apiCollection,
      context.zap,
    ].filter((mode) => mode !== undefined);
    if (modes.length > 1) {
      throw new RunnerConfigurationError(
        'A job can declare only one of a generic command, a Playwright project, a k6 script, an API collection and a ZAP scan',
      );
    }
    if (context.k6 !== undefined) return this.k6.execute(context);
    if (context.zap !== undefined) return this.executeZap(context);
    if (context.apiCollection !== undefined) return this.executeApi(context);
    if (command === undefined) return this.playwright.execute(context);
    return this.generic.execute({ ...context, command });
  }

  private async executeRecipe(context: ExecutionContext): Promise<ExecutionResult> {
    const alsoDeclared = [
      (context as { command?: GenericCommand }).command,
      context.playwrightProject,
      context.k6,
      context.apiCollection,
      context.zap,
    ].filter((mode) => mode !== undefined);
    if (alsoDeclared.length > 0) {
      throw new RunnerConfigurationError(
        'A recipe job cannot also declare a command, a Playwright project, a k6 script, an API collection or a ZAP scan',
      );
    }
    const recipes = this.recipeOptions.recipes ?? TOOL_RECIPES;
    const recipe = recipes.find((candidate) => candidate.id === context.recipeId);
    if (recipe === undefined) {
      throw new RunnerConfigurationError(
        `This runner has no \`${String(context.recipeId)}\` recipe`,
      );
    }
    if (context.inputDirectory === undefined) {
      throw new RunnerConfigurationError(
        `Recipe ${recipe.id} needs a workspace, and the job named none`,
      );
    }
    const backend = selectBackend(recipe.backend, this.backends);
    const artifactsPath =
      context.outputDirectory ??
      (await mkdtemp(join(tmpdir(), `lupin-artifacts-${context.jobId}-`)));
    const env: Record<string, string> = {};
    for (const key of recipe.env) {
      const value = process.env[key];
      if (value !== undefined) env[key] = value;
    }
    return executeRecipe({
      recipe,
      jobId: context.jobId,
      workspacePath: context.inputDirectory,
      artifactsPath,
      ...(context.cacheDirectory === undefined ? {} : { cachePath: context.cacheDirectory }),
      backend,
      solo: this.recipeOptions.solo ?? false,
      env,
      timeoutMs: context.deadlineMs,
      signal: context.signal,
    });
  }

  private executeZap(context: ExecutionContext): Promise<ExecutionResult> {
    if (this.zap === undefined) {
      throw new RunnerConfigurationError('This runner does not run ZAP scans');
    }
    return this.zap.execute(context);
  }

  private executeApi(context: ExecutionContext): Promise<ExecutionResult> {
    if (this.api === undefined) {
      throw new RunnerConfigurationError('This runner does not run API collections');
    }
    return this.api.execute(context);
  }

  async cleanup(workspacePath: string): Promise<void> {
    // A recipe's copy is made under the OS temp directory, outside the generic adapter's
    // workspace root; asking that adapter to delete it would be refused by its own guard.
    if (workspacePath.startsWith(join(tmpdir(), 'lupin-job-'))) {
      await rm(workspacePath, { recursive: true, force: true });
      return;
    }
    await this.generic.cleanup?.(workspacePath);
  }
}

/**
 * Reads a generic command out of a job's `configuration`.
 *
 * Parsed against `RunCommandSchema` rather than cast, because a job spec arrives
 * from a database and from other runners: a malformed argv would otherwise reach
 * `spawn` as something the operator never wrote. The parse is the boundary where
 * a bad row becomes a `CONFIG_FAILED` instead of a process spawn.
 */
export function readGenericCommand(
  configuration: Record<string, unknown>,
  repoMap: Readonly<Record<string, string>> = {},
): GenericCommand | undefined {
  const raw = configuration['command'];
  if (raw === undefined || raw === null) return undefined;
  const record =
    typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (record === null) {
    throw new RunnerConfigurationError('Job command must be an object');
  }
  const argv = readArgv(record);
  return {
    argv,
    workingDirectory:
      typeof record['workingDirectory'] === 'string' ? record['workingDirectory'] : '.',
    ...(typeof record['repository'] === 'string' && record['repository'].length > 0
      ? // The map is keyed by the path the API stores; a path with no entry is passed
        // through unchanged, so a runner on the same filesystem needs no map at all.
        { repository: repoMap[record['repository']] ?? record['repository'] }
      : {}),
    artifactGlobs: readGlobs(record),
    env: resolveDeclaredEnvironment(record['env']),
    evidence: record['evidence'] === 'exit-code' ? 'exit-code' : 'artifact',
  };
}

/**
 * The argv, or a refusal.
 *
 * Extracted because it is the only part of this function that can **throw**, and
 * folding a guard into the middle of an object literal is how the throwing path ends
 * up three branches deep and unreadable. A malformed argv would otherwise reach
 * `spawn` as something no operator wrote, and `spawn` does not validate.
 */
function readArgv(record: Record<string, unknown>): string[] {
  const argv = record['argv'];
  if (
    !Array.isArray(argv) ||
    argv.length === 0 ||
    argv.some((part) => typeof part !== 'string' || part.length === 0)
  ) {
    throw new RunnerConfigurationError('Job command must declare a non-empty argv of strings');
  }
  return argv as string[];
}

/** Only the string globs. A number or `null` in the list is dropped, not forwarded. */
function readGlobs(record: Record<string, unknown>): string[] {
  const globs = record['artifactGlobs'];
  if (!Array.isArray(globs)) return [];
  return globs.filter((glob): glob is string => typeof glob === 'string');
}

/**
 * Named variables, resolved from the **runner's** environment.
 *
 * The spec names a variable; the runner supplies its value. That is the whole point:
 * a spec that could carry a credential would be a credential in a database row, and
 * a variable that is unset is **omitted** rather than forwarded empty — a child
 * receiving `TOKEN=` cannot be distinguished from one receiving no `TOKEN` at all,
 * which is a failure the child cannot report and the operator cannot see.
 */
function resolveDeclaredEnvironment(declared: unknown): Record<string, string> {
  if (!Array.isArray(declared)) return {};
  const environment: Record<string, string> = {};
  for (const name of declared) {
    if (typeof name !== 'string' || name.length === 0) continue;
    const value = process.env[name];
    if (value !== undefined && value.length > 0) environment[name] = value;
  }
  return environment;
}
