import { randomUUID } from 'node:crypto';
import { dockerRun, type DockerIo } from './docker.js';
import { branchOf, commitOf, target, type Io } from './commands.js';
import { optional, parseOptions } from './args.js';
import { EXIT, type ExitCode, usage } from './errors.js';
import { send } from './http.js';
import { projectUrl, type Target } from './target.js';

/** The phases after which a run will not change again. */
const TERMINAL = new Set([
  // A response without a phase cannot be polled into one; treating it as terminal makes the
  // caller stop rather than spin until the deadline.
  'unknown',
  'complete',
  'cancelled',
  'timed_out',
  'runner_lost',
  'infra_failed',
  'config_failed',
  'blocked',
  'partial',
]);

interface RunBody {
  id?: unknown;
  phase?: unknown;
  outcome?: unknown;
  error?: { message?: unknown } | null;
}

interface Step {
  recipeId?: unknown;
  reason?: unknown;
}

interface ToolNote {
  toolId?: unknown;
  reason?: unknown;
}

interface PlanBody {
  steps?: Step[];
  gaps?: ToolNote[];
  excluded?: ToolNote[];
}

interface RunResultRow {
  recipeId: string;
  runId: string;
  phase: string;
  outcome: string;
}

type RunIo = Io & { err: (line: string) => void } & DockerIo;

/**
 * The offline precondition (QA OS W7): every image the plan names must already be local.
 * The cache and scanner databases live on the runner and the CLI cannot inspect them, so
 * this proves the half it can and names the exact command for the rest.
 */
function imageCatalogue(body: { tools?: unknown } | null): Map<string, string> {
  const images = new Map<string, string>();
  for (const row of Array.isArray(body?.tools) ? body.tools : []) {
    if (typeof row !== 'object' || row === null) continue;
    const entry = row as { id?: unknown; image?: unknown };
    if (typeof entry.id === 'string' && typeof entry.image === 'string' && entry.image !== '') {
      images.set(entry.id, entry.image);
    }
  }
  return images;
}

async function missingImages(
  io: RunIo,
  destination: Target,
  steps: readonly { recipeId: string }[],
): Promise<Array<{ recipeId: string; image: string }>> {
  const body = (await send(io.fetch, destination, new URL('/api/v1/tools', destination.origin), {
    method: 'GET',
  })) as { tools?: unknown } | null;
  const images = imageCatalogue(body);
  const missing: Array<{ recipeId: string; image: string }> = [];
  for (const step of steps) {
    const image = images.get(step.recipeId);
    if (image === undefined) continue;
    if (dockerRun(io, ['image', 'inspect', image]).status !== 0) {
      missing.push({ recipeId: step.recipeId, image });
    }
  }
  return missing;
}

async function offlineGuard(
  io: RunIo,
  destination: Target,
  steps: readonly { recipeId: string }[],
): Promise<ExitCode | null> {
  const missing = await missingImages(io, destination, steps);
  for (const item of missing) {
    io.err(`missing ${item.recipeId} (${item.image}); run \`lupin tools pull\``);
  }
  return missing.length === 0 ? null : EXIT.refused;
}

function sleepDefault(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * `lupin run` — plan from the project's scan, then start the recipes it found.
 *
 * The scan is the server's own detection, so this command carries no second detector. It is
 * sequential on purpose: the runner's slots and the per-recipe limits are the parallel
 * mechanism, and a CLI that opened five jobs against a one-slot runner would only queue
 * them.
 */
export async function runProject(argv: readonly string[], io: RunIo): Promise<ExitCode> {
  const parsed = parseOptions(argv, {
    values: ['project', 'recipe', 'exclude', 'branch', 'commit', 'timeout'],
    switches: ['yes', 'dry-run', 'json', 'offline'],
  });
  const destination = target(io, parsed);
  const recipes = splitList(optional(parsed, 'recipe'));
  const exclude = splitList(optional(parsed, 'exclude'));
  const timeoutMs = durationMs(optional(parsed, 'timeout') ?? '15m');

  const plan = await loadPlan(io, destination, recipes, exclude);
  const steps = selectedSteps(plan);
  announcePlan(plan, steps, io, parsed.switches.has('json'));
  if (steps.length === 0) {
    io.err('Nothing to run: the plan is empty.');
    return EXIT.ok;
  }
  const offline = parsed.switches.has('offline')
    ? await offlineGuard(io, destination, steps)
    : null;
  if (offline !== null) return offline;
  if (!parsed.switches.has('yes') || parsed.switches.has('dry-run')) {
    if (!parsed.switches.has('json')) io.out('Re-run with --yes to execute this plan.');
    return EXIT.ok;
  }

  const branch = branchOf(io, optional(parsed, 'branch'));
  const commit = commitOf(io, optional(parsed, 'commit'));
  const results: RunResultRow[] = [];
  for (const step of steps) {
    const runId = await startRun(io, destination, step.recipeId, branch, commit);
    if (runId === undefined) return EXIT.refused;
    const finished = await waitFor(io, destination, runId, timeoutMs);
    results.push(recordResult(io, step.recipeId, runId, finished, parsed.switches.has('json')));
  }

  if (parsed.switches.has('json')) io.out(JSON.stringify(results, null, 2));
  return verdictOf(results);
}

/** The project's own scan becomes the catalog plan; no second detector lives here. */
async function loadPlan(
  io: Io,
  destination: Target,
  recipes: readonly string[],
  exclude: readonly string[],
): Promise<PlanBody | null> {
  const scan = (await send(io.fetch, destination, projectUrl(destination, '/scan'), {
    method: 'GET',
  })) as { detected?: unknown } | null;
  const detected = Array.isArray(scan?.detected) ? scan.detected : [];
  return (await send(io.fetch, destination, new URL('/api/v1/runs/plan', destination.origin), {
    method: 'POST',
    contentType: 'application/json',
    body: JSON.stringify({
      detected,
      ...(recipes.length === 0 ? {} : { include: recipes }),
      ...(exclude.length === 0 ? {} : { exclude }),
    }),
  })) as PlanBody | null;
}

function selectedSteps(plan: PlanBody | null): Array<Step & { recipeId: string }> {
  return (plan?.steps ?? []).filter(
    (step): step is Step & { recipeId: string } => typeof step.recipeId === 'string',
  );
}

function announcePlan(
  plan: PlanBody | null,
  steps: ReadonlyArray<Step & { recipeId: string }>,
  io: Io,
  json: boolean,
): void {
  if (json) {
    io.out(JSON.stringify(plan ?? {}, null, 2));
    return;
  }
  for (const step of steps) io.out(`plan: ${step.recipeId} (${String(step.reason)})`);
  for (const gap of plan?.gaps ?? []) {
    io.out(`gap: ${String(gap.toolId)} — ${String(gap.reason)}`);
  }
  for (const skip of plan?.excluded ?? []) {
    io.out(`excluded: ${String(skip.toolId)} — ${String(skip.reason)}`);
  }
}

/** Queue one recipe; `undefined` is an install that accepted it without naming the run. */
async function startRun(
  io: Io & { err: (line: string) => void },
  destination: Target,
  recipeId: string,
  branch: string | undefined,
  commit: string | undefined,
): Promise<string | undefined> {
  const created = (await send(io.fetch, destination, new URL('/api/v1/runs', destination.origin), {
    method: 'POST',
    contentType: 'application/json',
    headers: { 'idempotency-key': randomUUID() },
    body: JSON.stringify({
      source: 'lupin-run',
      projectId: destination.project,
      ...(branch === undefined ? {} : { branch }),
      ...(commit === undefined ? {} : { commit }),
      configuration: { recipe: recipeId, workspacePath: io.cwd },
    }),
  })) as RunBody | null;
  const runId = typeof created?.id === 'string' ? created.id : undefined;
  if (runId === undefined) io.err(`The install accepted ${recipeId} without a run id.`);
  return runId;
}

function recordResult(
  io: Io & { err: (line: string) => void },
  recipeId: string,
  runId: string,
  finished: RunBody,
  json: boolean,
): RunResultRow {
  const phase = typeof finished.phase === 'string' ? finished.phase : 'unknown';
  const outcome = typeof finished.outcome === 'string' ? finished.outcome : 'unknown';
  const row = { recipeId, runId, phase, outcome };
  if (json) return row;
  io.out(`${recipeId}: ${phase}${outcome === 'unknown' ? '' : ` (${outcome})`}`);
  if (finished.error?.message !== undefined)
    io.err(`${recipeId}: ${String(finished.error.message)}`);
  return row;
}

async function waitFor(
  io: Io,
  targetValue: Target,
  runId: string,
  timeoutMs: number,
): Promise<RunBody> {
  const sleep = io.sleep ?? sleepDefault;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const body = (await send(
      io.fetch,
      targetValue,
      new URL(`/api/v1/runs/${encodeURIComponent(runId)}`, targetValue.origin),
      { method: 'GET' },
    )) as RunBody | null;
    const phase = typeof body?.phase === 'string' ? body.phase : 'unknown';
    if (TERMINAL.has(phase)) return body ?? {};
    if (Date.now() >= deadline) {
      return { ...(body ?? {}), phase: 'timed_out', outcome: 'timed_out' };
    }
    await sleep(2_000);
  }
}

function verdictOf(results: ReadonlyArray<{ outcome: string }>): ExitCode {
  if (results.some((result) => result.outcome === 'failed' || result.outcome === 'partial')) {
    return EXIT.gateFailed;
  }
  if (
    results.some((result) =>
      ['unknown', 'cancelled', 'timed_out', 'infra_failed', 'config_failed', 'blocked'].includes(
        result.outcome,
      ),
    )
  ) {
    return EXIT.refused;
  }
  return EXIT.ok;
}

function splitList(value: string | undefined): string[] {
  if (value === undefined) return [];
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

function durationMs(value: string): number {
  const match = /^(\d+)(ms|s|m|h)$/u.exec(value);
  if (match === null) throw usage('--timeout is a duration such as 15m, 30s or 1h');
  const amount = Number(match[1]);
  const unit = match[2];
  const factor = unit === 'ms' ? 1 : unit === 's' ? 1_000 : unit === 'm' ? 60_000 : 3_600_000;
  return amount * factor;
}
