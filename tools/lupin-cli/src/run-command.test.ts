import { describe, expect, it } from 'vitest';
import { run } from './cli.js';
import { EXIT } from './errors.js';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const ENV = {
  LUPIN_URL: 'http://127.0.0.1:3000',
  LUPIN_TOKEN: 'lup_test_token',
  LUPIN_PROJECT: PROJECT,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface HarnessOptions {
  outcome?: string;
  phase?: string;
  steps?: unknown[];
  plan?: unknown;
  scan?: unknown;
  created?: unknown;
  finished?: Record<string, unknown>;
  phases?: string[];
  omitSleep?: boolean;
  tools?: unknown[];
  toolsBody?: unknown;
  runTool?: (args: readonly string[]) => { status: number; stdout: string; stderr: string };
}

/** The fixture's answer to one request, in the order the run command asks. */
function respond(
  options: HarnessOptions,
  url: URL,
  method: string,
  polls: { count: number },
): Response {
  if (url.pathname === `/api/v1/projects/${PROJECT}/scan`) {
    return json(
      options.scan ?? {
        detected: [{ id: 'k6', name: 'k6', capability: 'performance', evidence: 'x' }],
      },
    );
  }
  if (url.pathname === '/api/v1/runs/plan') {
    if (options.plan !== undefined) return json(options.plan);
    return json({
      steps: options.steps ?? [{ recipeId: 'k6-load', reason: 'detected: x' }],
      gaps: [],
      excluded: [],
    });
  }
  if (url.pathname === '/api/v1/runs' && method === 'POST') {
    return json(options.created ?? { id: 'run-1' }, 202);
  }
  if (url.pathname === '/api/v1/runs/run-1') {
    const phase =
      options.phases === undefined
        ? (options.phase ?? 'complete')
        : (options.phases[Math.min(polls.count++, options.phases.length - 1)] ?? 'complete');
    return json(
      options.finished ?? { id: 'run-1', phase, outcome: options.outcome ?? 'passed', error: null },
    );
  }
  return json({ error: { code: 'NOT_FOUND', message: 'no fixture' } }, 404);
}

function harness(options: HarnessOptions = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const polls = { count: 0 };
  const io = {
    env: ENV,
    cwd: 'C:/repo',
    fetch: (async (url: URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ method, path: url.pathname, ...(body === undefined ? {} : { body }) });
      if (url.pathname === '/api/v1/tools') {
        return json('toolsBody' in options ? options.toolsBody : { tools: options.tools ?? [] });
      }
      return respond(options, url, method, polls);
    }) as unknown as typeof fetch,
    now: () => new Date('2026-11-11T00:00:00Z'),
    out: (line: string) => out.push(line),
    err: (line: string) => err.push(line),
    ...(options.omitSleep === true ? {} : { sleep: async () => undefined }),
    ...(options.runTool === undefined ? {} : { runTool: options.runTool }),
  };
  return { io, out, err, calls };
}

describe('lupin run', () => {
  it('plans from the project scan and executes the steps only with --yes', async () => {
    const preview = harness();
    expect(await run(['run'], preview.io)).toBe(EXIT.ok);
    expect(preview.out).toContain('plan: k6-load (detected: x)');
    expect(
      preview.calls.some((call) => call.method === 'POST' && call.path === '/api/v1/runs'),
    ).toBe(false);

    const executed = harness();
    expect(await run(['run', '--yes'], executed.io)).toBe(EXIT.ok);
    const started = executed.calls.find(
      (call) => call.method === 'POST' && call.path === '/api/v1/runs',
    );
    expect(started?.body).toMatchObject({
      source: 'lupin-run',
      projectId: PROJECT,
      configuration: { recipe: 'k6-load', workspacePath: 'C:/repo' },
    });
    expect(executed.out).toContain('k6-load: complete (passed)');
  });

  it('sends the include and exclude lists the caller named', async () => {
    const { io, calls } = harness();
    await run(['run', '--recipe', 'k6-load,zap-baseline', '--exclude', 'playwright', '--yes'], io);
    const planned = calls.find((call) => call.path === '/api/v1/runs/plan');
    expect(planned?.body).toMatchObject({
      include: ['k6-load', 'zap-baseline'],
      exclude: ['playwright'],
    });
  });

  it('exits 1 on a failed test and 3 on infrastructure', async () => {
    expect(await run(['run', '--yes'], harness({ outcome: 'failed' }).io)).toBe(EXIT.gateFailed);
    expect(
      await run(['run', '--yes'], harness({ outcome: 'infra_failed', phase: 'infra_failed' }).io),
    ).toBe(EXIT.refused);
    expect(await run(['run', '--yes', '--timeout', '1ms'], harness({ phase: 'running' }).io)).toBe(
      EXIT.refused,
    );
  });

  it('says out loud that an empty plan runs nothing', async () => {
    const { io, out, err } = harness({ steps: [] });
    expect(await run(['run', '--yes'], io)).toBe(EXIT.ok);
    expect(err).toEqual(['Nothing to run: the plan is empty.']);
    expect(out).toEqual([]);
  });

  it('prints gaps and exclusions, and drops a step with no recipe id', async () => {
    const { io, out } = harness({
      plan: {
        steps: [{ recipeId: 'k6-load', reason: 'detected: x' }, { reason: 'no id' }],
        gaps: [{ toolId: 'vitest', reason: 'no recipe for vitest' }],
        excluded: [{ toolId: 'zap', reason: 'excluded by the plan' }],
      },
    });
    expect(await run(['run'], io)).toBe(EXIT.ok);
    expect(out).toEqual([
      'plan: k6-load (detected: x)',
      'gap: vitest — no recipe for vitest',
      'excluded: zap — excluded by the plan',
      'Re-run with --yes to execute this plan.',
    ]);
  });

  it('prints the plan and the results as JSON', async () => {
    const preview = harness({
      plan: {
        steps: [{ recipeId: 'k6-load', reason: 'detected: x' }],
        gaps: [],
        excluded: [],
      },
    });
    expect(await run(['run', '--json'], preview.io)).toBe(EXIT.ok);
    expect(JSON.parse(preview.out.join('\n'))).toMatchObject({ steps: [{ recipeId: 'k6-load' }] });

    const executed = harness();
    expect(await run(['run', '--yes', '--json'], executed.io)).toBe(EXIT.ok);
    expect(executed.out).toHaveLength(2);
    expect(JSON.parse(executed.out[1] ?? '')).toEqual([
      { recipeId: 'k6-load', runId: 'run-1', phase: 'complete', outcome: 'passed' },
    ]);
  });

  it('sends the branch and commit it was given', async () => {
    const { io, calls } = harness();
    await run(['run', '--yes', '--branch', 'main', '--commit', 'abc1234'], io);
    const started = calls.find((call) => call.method === 'POST' && call.path === '/api/v1/runs');
    expect(started?.body).toMatchObject({ branch: 'main', commit: 'abc1234' });
  });

  it('refuses an accepted run with no id, and reports the run’s error sentence', async () => {
    const bare = harness({ created: {} });
    expect(await run(['run', '--yes'], bare.io)).toBe(EXIT.refused);
    expect(bare.err).toEqual(['The install accepted k6-load without a run id.']);

    const errored = harness({
      finished: {
        id: 'run-1',
        phase: 'complete',
        outcome: 'passed',
        error: { message: 'warning' },
      },
    });
    expect(await run(['run', '--yes'], errored.io)).toBe(EXIT.ok);
    expect(errored.err).toEqual(['k6-load: warning']);
  });

  it('reads a scan that is not an object as nothing detected, and refuses a bad duration', async () => {
    const scan = harness({ scan: { detected: 'nope' } });
    expect(await run(['run'], scan.io)).toBe(EXIT.ok);
    const planned = scan.calls.find((call) => call.path === '/api/v1/runs/plan');
    expect(planned?.body).toMatchObject({ detected: [] });

    const invalid = harness();
    expect(await run(['run', '--timeout', 'eventually'], invalid.io)).toBe(EXIT.usage);
    expect(invalid.calls).toEqual([]);
  });

  it('accepts every duration unit and treats a dry run as a preview', async () => {
    for (const timeout of ['1s', '1h', '500ms']) {
      expect(await run(['run', '--yes', '--timeout', timeout], harness().io)).toBe(EXIT.ok);
    }
    const dry = harness();
    expect(await run(['run', '--yes', '--dry-run'], dry.io)).toBe(EXIT.ok);
    expect(dry.calls.some((call) => call.method === 'POST' && call.path === '/api/v1/runs')).toBe(
      false,
    );
  });

  it('exits 1 on a partial result', async () => {
    expect(await run(['run', '--yes'], harness({ outcome: 'partial', phase: 'partial' }).io)).toBe(
      EXIT.gateFailed,
    );
  });

  it('prints a null plan as an empty object in JSON mode', async () => {
    const { io, out } = harness({ plan: null });
    expect(await run(['run', '--json'], io)).toBe(EXIT.ok);
    expect(JSON.parse(out.join('\n'))).toEqual({});
  });

  it('waits through a running phase with the default sleep', async () => {
    const { io } = harness({ phases: ['running', 'complete'], omitSleep: true });
    expect(await run(['run', '--yes', '--timeout', '5s'], io)).toBe(EXIT.ok);
  });

  it('reads a finished run with no phase as unknown', async () => {
    const { io } = harness({ finished: { id: 'run-1', outcome: 'passed' } });
    expect(await run(['run', '--yes'], io)).toBe(EXIT.ok);
  });

  it('passes an outcome the server did not name as unknown', async () => {
    const { io, out } = harness({
      finished: { id: 'run-1', phase: 'complete' },
    });
    expect(await run(['run', '--yes'], io)).toBe(EXIT.refused);
    expect(out).toContain('k6-load: complete');
  });

  it('refuses to start offline when a recipe image is not local', async () => {
    const image = `grafana/k6@sha256:${'b'.repeat(64)}`;
    const { io, err, calls } = harness({
      tools: [{ id: 'k6-load', image }],
      runTool: () => ({ status: 1, stdout: '', stderr: 'no such image' }),
    });
    expect(await run(['run', '--offline', '--yes'], io)).toBe(EXIT.refused);
    expect(err.join('\n')).toContain('lupin tools pull');
    expect(err.join('\n')).toContain('k6-load');
    expect(calls.some((call) => call.method === 'POST' && call.path === '/api/v1/runs')).toBe(
      false,
    );
  });

  it('starts offline when every recipe image is already local', async () => {
    const image = `grafana/k6@sha256:${'b'.repeat(64)}`;
    const { io, calls } = harness({
      tools: [{ id: 'k6-load', image }],
      runTool: () => ({ status: 0, stdout: '', stderr: '' }),
    });
    expect(await run(['run', '--offline', '--yes'], io)).toBe(EXIT.ok);
    expect(calls.some((call) => call.method === 'POST' && call.path === '/api/v1/runs')).toBe(true);
  });
});

describe('lupin run offline catalogue handling', () => {
  it('ignores malformed catalogue rows instead of calling them missing', async () => {
    const image = `grafana/k6@sha256:${'b'.repeat(64)}`;
    let called = 0;
    const { io } = harness({
      toolsBody: {
        tools: [null, { id: 'k6-load' }, { id: 'k6-load', image: '' }, { id: 'k6-load', image }],
      },
      runTool: () => {
        called += 1;
        return { status: 0, stdout: '', stderr: '' };
      },
    });
    expect(await run(['run', '--offline', '--yes'], io)).toBe(EXIT.ok);
    expect(called).toBe(1);
  });

  it('starts offline when the catalogue is not an object at all', async () => {
    const { io, calls } = harness({
      toolsBody: null,
      runTool: () => ({ status: 1, stdout: '', stderr: '' }),
    });
    expect(await run(['run', '--offline', '--yes'], io)).toBe(EXIT.ok);
    expect(calls.some((call) => call.method === 'POST' && call.path === '/api/v1/runs')).toBe(true);
  });
});
