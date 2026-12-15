import { spawnSync } from 'node:child_process';
import type { Io } from './commands.js';
import { optional, parseOptions } from './args.js';
import { dockerRun, type DockerIo } from './docker.js';
import { CliError, EXIT, usage, type ExitCode } from './errors.js';
import { send } from './http.js';
import { resolveOriginTarget, type Target } from './target.js';

/** A command's IO, plus the two probes a diagnosis needs but a normal run does not. */
export type DoctorIo = Io & {
  err: (line: string) => void;
  /** Whether a container runtime is usable. Injectable so the test needs no daemon. */
  docker?: () => { ok: boolean; detail: string };
};

interface ToolRow {
  id?: unknown;
  category?: unknown;
  support?: unknown;
  version?: unknown;
  backend?: unknown;
  image?: unknown;
}

/** `lupin tools [--json]` — what this install can run, and at what level. */
export async function tools(argv: readonly string[], io: Io): Promise<ExitCode> {
  if (argv[0] === 'pull') return pullTools(argv.slice(1), io);
  const parsed = parseOptions(argv, { values: [], switches: ['json'] });
  const target = resolveOriginTarget(io.env);
  const body = (await send(io.fetch, target, new URL('/api/v1/tools', target.origin), {
    method: 'GET',
  })) as { tools?: unknown } | null;
  const rows: ToolRow[] = Array.isArray(body?.tools)
    ? body.tools.filter((row): row is ToolRow => typeof row === 'object' && row !== null)
    : [];
  if (parsed.switches.has('json')) {
    io.out(JSON.stringify(rows, null, 2));
    return EXIT.ok;
  }
  if (rows.length === 0) {
    io.out('This install carries no tool recipes.');
    return EXIT.ok;
  }
  io.out('ID\tLEVEL\tCATEGORY\tVERSION\tBACKEND');
  for (const row of rows) {
    io.out(
      `${String(row.id)}\t${String(row.support)}\t${String(row.category)}\t${
        row.version === null || row.version === undefined ? '-' : String(row.version)
      }\t${String(row.backend)}`,
    );
  }
  return EXIT.ok;
}

type PullIo = Io & DockerIo;

interface PullResult {
  id: string;
  image: string;
  status: 'pulled' | 'failed';
  detail: string;
}

/**
 * `lupin tools pull` (QA OS W7): fetch every pinned recipe image and prove the digest.
 *
 * A pull that resolves a tag to a different digest is refused rather than accepted: the
 * recipe's claim is the digest, and an image that changed under it is not the recipe. The
 * Cypress cache is populated from the image the same pull fetched, because the hardened job
 * cannot write its own home and the cache must exist before an offline run.
 */
function digestExpected(image: string): string | null {
  const at = image.indexOf('@');
  const expected = at === -1 ? '' : image.slice(at);
  return expected.startsWith('@sha256:') ? expected : null;
}

function pullFailure(row: { id: string; image: string }, pulled: { stderr: string }): PullResult {
  const detail = pulled.stderr.trim();
  return {
    id: row.id,
    image: row.image,
    status: 'failed',
    detail: detail === '' ? 'docker pull failed' : detail,
  };
}

function inspectPull(io: PullIo, row: { id: string; image: string }, expected: string): PullResult {
  const inspected = dockerRun(io, [
    'image',
    'inspect',
    row.image,
    '--format',
    '{{index .RepoDigests 0}}',
  ]);
  const resolved = inspected.stdout.trim();
  if (inspected.status !== 0 || !resolved.endsWith(expected)) {
    return {
      id: row.id,
      image: row.image,
      status: 'failed',
      detail: `the pulled digest ${resolved === '' ? '(none)' : resolved} does not match ${expected}`,
    };
  }
  return { id: row.id, image: row.image, status: 'pulled', detail: expected };
}

function pullOne(io: PullIo, row: { id: string; image: string }): PullResult {
  const expected = digestExpected(row.image);
  if (expected === null) {
    return {
      id: row.id,
      image: row.image,
      status: 'failed',
      detail: 'the recipe is not digest-pinned',
    };
  }
  const pulled = dockerRun(io, ['pull', row.image]);
  return pulled.status === 0 ? inspectPull(io, row, expected) : pullFailure(row, pulled);
}

function populateCypress(
  io: PullIo,
  images: readonly { id: string; image: string }[],
  cache: string | undefined,
): PullResult | null {
  const cypress = images.find((row) => row.id.includes('cypress'));
  if (cache === undefined || cache === '' || cypress === undefined) return null;
  const copied = dockerRun(io, [
    'run',
    '--rm',
    '--entrypoint',
    'sh',
    '-v',
    `${cache}:/cache`,
    cypress.image,
    '-c',
    'mkdir -p /cache && cp -a /root/.cache/Cypress/. /cache/',
  ]);
  const detail = copied.stderr.trim();
  return {
    id: 'cypress-cache',
    image: cypress.image,
    status: copied.status === 0 ? 'pulled' : 'failed',
    detail:
      copied.status === 0 ? `populated ${cache}` : detail === '' ? 'the cache copy failed' : detail,
  };
}

function catalogueOf(body: { tools?: unknown } | null): ToolRow[] {
  return Array.isArray(body?.tools)
    ? body.tools.filter((row): row is ToolRow => typeof row === 'object' && row !== null)
    : [];
}

function imageRows(rows: readonly ToolRow[]): Array<ToolRow & { id: string; image: string }> {
  return rows.filter(
    (row): row is ToolRow & { id: string; image: string } =>
      typeof row.id === 'string' && typeof row.image === 'string' && row.image !== '',
  );
}

function reportPull(results: readonly PullResult[], io: Io, asJson: boolean): void {
  if (asJson) {
    io.out(JSON.stringify(results, null, 2));
    return;
  }
  for (const result of results) {
    io.out(
      result.status === 'pulled'
        ? `pulled ${result.id} ${result.detail}`
        : `failed ${result.id} - ${result.detail}`,
    );
  }
}

async function pullTools(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, { values: ['cache'], switches: ['json'] });
  const target = resolveOriginTarget(io.env);
  const body = (await send(io.fetch, target, new URL('/api/v1/tools', target.origin), {
    method: 'GET',
  })) as { tools?: unknown } | null;
  const images = imageRows(catalogueOf(body));
  if (images.length === 0) {
    throw usage('This install carries no container recipe images to pull.');
  }

  const ioPull = io as PullIo;
  const results = images.map((row) => pullOne(ioPull, row));
  const cacheResult = populateCypress(ioPull, images, optional(parsed, 'cache'));
  if (cacheResult !== null) results.push(cacheResult);

  reportPull(results, io, parsed.switches.has('json'));
  return results.every((result) => result.status === 'pulled') ? EXIT.ok : EXIT.gateFailed;
}

interface Check {
  name: string;
  ok: boolean;
  detail: string;
  fatal: boolean;
}

interface Configuration {
  check: Check;
  target?: Target;
}

function configuration(io: DoctorIo): Configuration {
  try {
    const target = resolveOriginTarget(io.env);
    return {
      check: {
        name: 'configuration',
        ok: true,
        detail: `LUPIN_URL and LUPIN_TOKEN are set for ${target.origin.origin}`,
        fatal: true,
      },
      target,
    };
  } catch (error) {
    return {
      check: {
        name: 'configuration',
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
        fatal: true,
      },
    };
  }
}

async function serverCheck(io: DoctorIo, target: Target): Promise<Check> {
  try {
    const health = (await send(io.fetch, target, new URL('/api/v1/health', target.origin), {
      method: 'GET',
    })) as { status?: unknown } | null;
    return {
      name: 'server',
      ok: health?.status === 'healthy',
      detail:
        health?.status === 'healthy'
          ? 'the API is healthy'
          : `the API answered ${String(health?.status ?? 'nothing')}`,
      fatal: true,
    };
  } catch (error) {
    return {
      name: 'server',
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
      fatal: true,
    };
  }
}

async function credentialCheck(
  io: DoctorIo,
  target: Target,
): Promise<{ check: Check; unauthorised: boolean }> {
  try {
    await send(io.fetch, target, new URL('/api/v1/runs?limit=1', target.origin), {
      method: 'GET',
    });
    return {
      check: {
        name: 'credential',
        ok: true,
        detail: 'LUPIN_TOKEN can read this workspace',
        fatal: true,
      },
      unauthorised: false,
    };
  } catch (error) {
    const unauthorised = error instanceof CliError && error.exitCode === EXIT.unauthorised;
    return {
      check: {
        name: 'credential',
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
        fatal: true,
      },
      unauthorised,
    };
  }
}

function containerCheck(io: DoctorIo): Check {
  const docker = (io.docker ?? probeDocker)();
  return {
    name: 'container-runtime',
    ok: docker.ok,
    detail: docker.ok
      ? docker.detail
      : `${docker.detail} — container recipes need Docker; host recipes do not`,
    // A host-only run does not need Docker, so this is a warning rather than a refusal.
    fatal: false,
  };
}

/** `lupin doctor [--json]` — whether this host can reach a verdict. */
export async function doctor(argv: readonly string[], io: DoctorIo): Promise<ExitCode> {
  const parsed = parseOptions(argv, { values: [], switches: ['json'] });
  const config = configuration(io);
  if (config.target === undefined) {
    report(io, [config.check], parsed.switches.has('json'));
    return EXIT.usage;
  }

  const credential = await credentialCheck(io, config.target);
  const checks = [config.check, await serverCheck(io, config.target), credential.check];
  if (credential.unauthorised) {
    report(io, checks, parsed.switches.has('json'));
    return EXIT.unauthorised;
  }
  checks.push(containerCheck(io));
  return report(io, checks, parsed.switches.has('json'));
}

export function probeDocker(): { ok: boolean; detail: string } {
  const probe = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
    encoding: 'utf8',
    timeout: 5_000,
    windowsHide: true,
  });
  if (probe.error !== undefined) return { ok: false, detail: probe.error.message };
  if (probe.status !== 0) {
    return { ok: false, detail: (probe.stderr || 'docker info did not succeed').trim() };
  }
  const version = probe.stdout.trim();
  return version === ''
    ? { ok: false, detail: 'docker answered without a server version' }
    : { ok: true, detail: `Docker server ${version}` };
}

function mark(check: Check): string {
  if (check.ok) return 'ok';
  return check.fatal ? 'FAIL' : 'warn';
}

function report(io: DoctorIo, checks: readonly Check[], json: boolean): ExitCode {
  const failed = checks.filter((check) => check.fatal && !check.ok);
  if (json) {
    io.out(JSON.stringify({ ok: failed.length === 0, checks }, null, 2));
  } else {
    for (const check of checks) io.out(`${mark(check)} ${check.name}: ${check.detail}`);
  }
  return failed.length === 0 ? EXIT.ok : EXIT.refused;
}
