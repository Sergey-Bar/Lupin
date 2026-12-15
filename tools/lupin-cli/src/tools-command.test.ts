import { describe, expect, it } from 'vitest';
import { run } from './cli.js';
import { EXIT } from './errors.js';

const ENV = {
  LUPIN_URL: 'http://127.0.0.1:3000',
  LUPIN_TOKEN: 'lup_test_token',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function harness(
  options: {
    env?: Record<string, string | undefined>;
    routes?: Record<string, (url: URL) => Response>;
    docker?: { ok: boolean; detail: string };
    injectDocker?: boolean;
    runTool?: (args: readonly string[]) => { status: number; stdout: string; stderr: string };
  } = {},
) {
  const out: string[] = [];
  const err: string[] = [];
  const fetched: string[] = [];
  const routes = options.routes ?? {};
  const io = {
    env: options.env ?? ENV,
    cwd: '.',
    fetch: (async (url: URL) => {
      fetched.push(`${url.pathname}${url.search}`);
      const route = routes[url.pathname];
      return route === undefined
        ? json({ error: { code: 'NOT_FOUND', message: 'no fixture route' } }, 404)
        : route(url);
    }) as unknown as typeof fetch,
    now: () => new Date('2026-11-11T00:00:00Z'),
    out: (line: string) => out.push(line),
    err: (line: string) => err.push(line),
    ...(options.injectDocker === false
      ? {}
      : { docker: () => options.docker ?? { ok: true, detail: 'Docker server 27.0.0' } }),
    ...(options.runTool === undefined ? {} : { runTool: options.runTool }),
  };
  return { io, out, err, fetched };
}

describe('lupin tools', () => {
  it('prints the catalogue the install carries, with its level and version', async () => {
    const { io, out } = harness({
      routes: {
        '/api/v1/tools': () =>
          json({
            tools: [
              {
                id: 'k6-load',
                category: 'performance',
                support: 'execute',
                version: '2.4.0',
                backend: 'container',
              },
            ],
          }),
      },
    });
    expect(await run(['tools'], io)).toBe(EXIT.ok);
    expect(out).toEqual([
      'ID\tLEVEL\tCATEGORY\tVERSION\tBACKEND',
      'k6-load\texecute\tperformance\t2.4.0\tcontainer',
    ]);
  });

  it('prints the rows as JSON on request', async () => {
    const { io, out } = harness({
      routes: {
        '/api/v1/tools': () => json({ tools: [{ id: 'playwright', support: 'execute' }] }),
      },
    });
    expect(await run(['tools', '--json'], io)).toBe(EXIT.ok);
    expect(JSON.parse(out.join('\n'))).toEqual([{ id: 'playwright', support: 'execute' }]);
  });

  it('says an empty catalogue out loud rather than printing a bare header', async () => {
    const { io, out } = harness({ routes: { '/api/v1/tools': () => json({ tools: [] }) } });
    expect(await run(['tools'], io)).toBe(EXIT.ok);
    expect(out).toEqual(['This install carries no tool recipes.']);
  });

  it('treats a response without a tools array as an empty catalogue', async () => {
    const empty = harness({ routes: { '/api/v1/tools': () => json({}) } });
    expect(await run(['tools'], empty.io)).toBe(EXIT.ok);
    expect(empty.out).toEqual(['This install carries no tool recipes.']);

    const nothing = harness({ routes: { '/api/v1/tools': () => json(null) } });
    expect(await run(['tools'], nothing.io)).toBe(EXIT.ok);
    expect(nothing.out).toEqual(['This install carries no tool recipes.']);
  });

  it('drops a value that is not a recipe row and still prints JSON', async () => {
    const { io, out } = harness({
      routes: {
        '/api/v1/tools': () =>
          json({
            tools: [null, 42, { id: 'k6-load', support: 'execute', category: 'performance' }],
          }),
      },
    });
    expect(await run(['tools', '--json'], io)).toBe(EXIT.ok);
    expect(JSON.parse(out.join('\n'))).toEqual([
      { id: 'k6-load', support: 'execute', category: 'performance' },
    ]);

    const empty = harness({ routes: { '/api/v1/tools': () => json({ tools: [] }) } });
    expect(await run(['tools', '--json'], empty.io)).toBe(EXIT.ok);
    expect(JSON.parse(empty.out.join('\n'))).toEqual([]);
  });

  it('prints a dash for a version the recipe does not record', async () => {
    const { io, out } = harness({
      routes: {
        '/api/v1/tools': () =>
          json({
            tools: [
              {
                id: 'playwright',
                category: 'browser',
                support: 'execute',
                version: null,
                backend: 'container',
              },
              {
                id: 'cypress',
                category: 'browser',
                support: 'execute',
                version: undefined,
                backend: 'container',
              },
            ],
          }),
      },
    });
    expect(await run(['tools'], io)).toBe(EXIT.ok);
    expect(out[1]).toBe('playwright\texecute\tbrowser\t-\tcontainer');
    expect(out[2]).toBe('cypress\texecute\tbrowser\t-\tcontainer');
  });
});

describe('lupin doctor', () => {
  it('reports each prerequisite, and a missing container runtime is only a warning', async () => {
    const { io, out } = harness({
      routes: {
        '/api/v1/health': () => json({ status: 'healthy' }),
        '/api/v1/runs': () => json([]),
      },
      docker: { ok: false, detail: 'docker: command not found' },
    });
    expect(await run(['doctor'], io)).toBe(EXIT.ok);
    expect(out.some((line) => line.startsWith('ok configuration'))).toBe(true);
    expect(out.some((line) => line.startsWith('ok server'))).toBe(true);
    expect(out.some((line) => line.startsWith('ok credential'))).toBe(true);
    expect(out.some((line) => line.startsWith('warn container-runtime'))).toBe(true);
  });

  it('exits 2 when the environment cannot name an install, without sending anything', async () => {
    const { io, out, fetched } = harness({ env: {} });
    expect(await run(['doctor'], io)).toBe(EXIT.usage);
    expect(fetched).toEqual([]);
    expect(out[0]).toMatch(/^FAIL configuration:/u);
  });

  it('exits 3 when the credential is refused', async () => {
    const { io } = harness({
      routes: {
        '/api/v1/health': () => json({ status: 'healthy' }),
        '/api/v1/runs': () =>
          json({ error: { code: 'UNAUTHENTICATED', message: 'token refused' } }, 401),
      },
    });
    expect(await run(['doctor'], io)).toBe(EXIT.unauthorised);
  });

  it('prints the same checks as JSON', async () => {
    const { io, out } = harness({
      env: {},
    });
    expect(await run(['doctor', '--json'], io)).toBe(EXIT.usage);
    const body = JSON.parse(out.join('\n')) as { ok: boolean; checks: unknown[] };
    expect(body.ok).toBe(false);
    expect(body.checks).toHaveLength(1);
  });

  it('prints a passing diagnosis as JSON', async () => {
    const { io, out } = harness({
      routes: {
        '/api/v1/health': () => json({ status: 'healthy' }),
        '/api/v1/runs': () => json([]),
      },
    });
    expect(await run(['doctor', '--json'], io)).toBe(EXIT.ok);
    const body = JSON.parse(out.join('\n')) as { ok: boolean; checks: unknown[] };
    expect(body.ok).toBe(true);
    expect(body.checks).toHaveLength(4);
  });

  it('fails a server that answers unhealthy, and one that cannot be reached', async () => {
    const degraded = harness({
      routes: {
        '/api/v1/health': () => json({ status: 'degraded' }),
        '/api/v1/runs': () => json([]),
      },
    });
    expect(await run(['doctor'], degraded.io)).toBe(EXIT.refused);
    expect(degraded.out).toContain('FAIL server: the API answered degraded');

    const unreachable = harness({
      routes: {
        '/api/v1/health': () => json({ status: 'not_ready', reason: 'down' }, 503),
        '/api/v1/runs': () => json([]),
      },
    });
    expect(await run(['doctor'], unreachable.io)).toBe(EXIT.refused);
    expect(unreachable.out.some((line) => line.startsWith('FAIL server:'))).toBe(true);
  });

  it('reports a missing container runtime in JSON without failing', async () => {
    const { io, out } = harness({
      docker: { ok: false, detail: 'no daemon' },
      routes: {
        '/api/v1/health': () => json({ status: 'healthy' }),
        '/api/v1/runs': () => json([]),
      },
    });
    expect(await run(['doctor', '--json'], io)).toBe(EXIT.ok);
    const body = JSON.parse(out.join('\n')) as { ok: boolean; checks: Array<{ ok: boolean }> };
    expect(body.ok).toBe(true);
    expect(body.checks[3]?.ok).toBe(false);
  });

  it('reports a server that answered nothing', async () => {
    const { io, out } = harness({
      routes: {
        '/api/v1/health': () => json(null),
        '/api/v1/runs': () => json([]),
      },
    });
    expect(await run(['doctor'], io)).toBe(EXIT.refused);
    expect(out).toContain('FAIL server: the API answered nothing');
  });

  it('reports a credential refusal that is not a 401 as a failed check', async () => {
    const { io, out } = harness({
      routes: {
        '/api/v1/health': () => json({ status: 'healthy' }),
        '/api/v1/runs': () => json({ error: { code: 'BOOM', message: 'server broke' } }, 500),
      },
    });
    expect(await run(['doctor'], io)).toBe(EXIT.refused);
    expect(out.some((line) => line.startsWith('FAIL credential:'))).toBe(true);
  });

  it('probes the real container runtime when no probe was injected', async () => {
    const { io, out } = harness({
      injectDocker: false,
      routes: {
        '/api/v1/health': () => json({ status: 'healthy' }),
        '/api/v1/runs': () => json([]),
      },
    });
    expect(await run(['doctor'], io)).toBe(EXIT.ok);
    expect(out.some((line) => /^(ok|warn) container-runtime:/u.test(line))).toBe(true);
  });
});

const IMAGE = `mcr.microsoft.com/playwright@sha256:${'b'.repeat(64)}`;

function pullHarness(
  tools: unknown[],
  inspectStdout = IMAGE,
  pullStatus = 0,
  inspectStatus = 0,
  pullStderr = 'denied',
  runStatus = 0,
): {
  io: ReturnType<typeof harness>['io'];
  out: string[];
  err: string[];
  calls: string[][];
} {
  const calls: string[][] = [];
  const { io, out, err } = harness({
    routes: { '/api/v1/tools': () => json({ tools }) },
    runTool: (args) => {
      calls.push([...args]);
      if (args[0] === 'pull') {
        return { status: pullStatus, stdout: '', stderr: pullStatus === 0 ? '' : pullStderr };
      }
      if (args[0] === 'image') {
        return {
          status: inspectStatus,
          stdout: `${inspectStdout}\n`,
          stderr: inspectStatus === 0 ? '' : 'inspect denied',
        };
      }
      return { status: runStatus, stdout: '', stderr: runStatus === 0 ? '' : 'copy denied' };
    },
  });
  return { io, out, err, calls };
}

describe('lupin tools pull', () => {
  it('pulls every pinned image and proves the digest', async () => {
    const { io, out, calls } = pullHarness([{ id: 'playwright', image: IMAGE }]);
    expect(await run(['tools', 'pull'], io)).toBe(EXIT.ok);
    expect(out).toEqual([`pulled playwright ${IMAGE.slice(IMAGE.indexOf('@'))}`]);
    expect(calls[0]).toEqual(['pull', IMAGE]);
    expect(calls[1]?.[0]).toBe('image');
  });

  it('refuses an image whose resolved digest is not the pinned one', async () => {
    const other = `mcr.microsoft.com/playwright@sha256:${'c'.repeat(64)}`;
    const { io, out } = pullHarness([{ id: 'playwright', image: IMAGE }], other);
    expect(await run(['tools', 'pull'], io)).toBe(EXIT.gateFailed);
    expect(out[0]).toContain('does not match');
  });

  it('refuses a recipe that is not digest-pinned', async () => {
    const { io, out, calls } = pullHarness([{ id: 'alpine', image: 'alpine:3.22' }]);
    expect(await run(['tools', 'pull'], io)).toBe(EXIT.gateFailed);
    expect(out[0]).toContain('not digest-pinned');
    expect(calls).toEqual([]);
  });

  it('populates the Cypress cache from the image it pulled', async () => {
    const cypress = `cypress/included@sha256:${'d'.repeat(64)}`;
    const { io, out, calls } = pullHarness([{ id: 'cypress', image: cypress }], cypress);
    expect(await run(['tools', 'pull', '--cache', 'C:/cache/cypress'], io)).toBe(EXIT.ok);
    expect(out.some((line) => line.includes('populated C:/cache/cypress'))).toBe(true);
    expect(
      calls.some((call) => call[0] === 'run' && call.includes('C:/cache/cypress:/cache')),
    ).toBe(true);
  });

  it('prints the pull report as JSON', async () => {
    const { io, out } = pullHarness([{ id: 'playwright', image: IMAGE }]);
    expect(await run(['tools', 'pull', '--json'], io)).toBe(EXIT.ok);
    const report = JSON.parse(out.join('\n')) as Array<{ id: string; status: string }>;
    expect(report).toEqual([
      { id: 'playwright', image: IMAGE, status: 'pulled', detail: IMAGE.slice(IMAGE.indexOf('@')) },
    ]);
  });

  it('reports a refused pull and a refused inspect as failures', async () => {
    const pullFailed = pullHarness([{ id: 'playwright', image: IMAGE }], IMAGE, 1);
    expect(await run(['tools', 'pull'], pullFailed.io)).toBe(EXIT.gateFailed);
    expect(pullFailed.out[0]).toContain('denied');

    const inspectFailed = pullHarness([{ id: 'playwright', image: IMAGE }], IMAGE, 0, 1);
    expect(await run(['tools', 'pull'], inspectFailed.io)).toBe(EXIT.gateFailed);
    expect(inspectFailed.out[0]).toContain('does not match');
  });

  it('refuses to pull when the install carries no image at all', async () => {
    const { io, err } = pullHarness([{ id: 'host-tool', image: null }]);
    expect(await run(['tools', 'pull'], io)).toBe(EXIT.usage);
    expect(err.join('\n')).toContain('no container recipe images');
  });

  it('does not touch a cache when no Cypress recipe is carried', async () => {
    const { io, calls } = pullHarness([{ id: 'playwright', image: IMAGE }]);
    expect(await run(['tools', 'pull', '--cache', 'C:/cache'], io)).toBe(EXIT.ok);
    expect(calls.some((call) => call[0] === 'run')).toBe(false);
  });
});

describe('lupin tools pull edge cases', () => {
  it('refuses a catalogue answer with no tools array', async () => {
    const { io, err } = harness({ routes: { '/api/v1/tools': () => json({}) } });
    expect(await run(['tools', 'pull'], io)).toBe(EXIT.usage);
    expect(err.join('\n')).toContain('no container recipe images');
  });

  it('names a pull failure that carried no stderr', async () => {
    const { io, out } = pullHarness([{ id: 'playwright', image: IMAGE }], IMAGE, 1, 0, '');
    expect(await run(['tools', 'pull'], io)).toBe(EXIT.gateFailed);
    expect(out[0]).toContain('docker pull failed');
  });

  it('says (none) when the inspect resolved no digest', async () => {
    const { io, out } = pullHarness([{ id: 'playwright', image: IMAGE }], '', 0, 0);
    expect(await run(['tools', 'pull'], io)).toBe(EXIT.gateFailed);
    expect(out[0]).toContain('(none)');
  });
});

describe('the Cypress cache pull failure', () => {
  it('reports a failed cache copy and exits 1', async () => {
    const cypress = `cypress/included@sha256:${'d'.repeat(64)}`;
    const { io, out } = pullHarness(
      [{ id: 'cypress', image: cypress }],
      cypress,
      0,
      0,
      'denied',
      1,
    );
    expect(await run(['tools', 'pull', '--cache', 'C:/cache'], io)).toBe(EXIT.gateFailed);
    expect(
      out.some((line) => line.includes('failed cypress-cache') && line.includes('copy denied')),
    ).toBe(true);
  });
});
