import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Io } from './commands.js';
import type { Git } from './diff-guard-command.js';
import {
  addedLinesFromDiff,
  changedFilesFromGit,
  markTimeout,
  parseWait,
  unfinishedRun,
  verdict,
} from './verdict-command.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SHA = 'a'.repeat(40);

interface Call {
  url: URL;
  init: RequestInit;
}

function payload(checks: number) {
  return {
    sha: SHA,
    checks: Array.from({ length: checks }, (_, index) => ({
      name: `Lupin: app-${String(index)}`,
      status: 'completed',
      conclusion: 'success',
      output: { title: 'Branch verdict: passed', summary: 'ok', annotations: [] },
    })),
    comment: { marker: '<!-- lupin-branch-verdict -->', body: 'body' },
  };
}

function answer(over: Record<string, unknown> = {}) {
  return {
    branch: 'feature',
    commit: SHA,
    verdict: 'passed',
    pending: false,
    reasons: [],
    tests: { runIds: ['run-1'], unfinished: 0 },
    projects: [],
    githubPayload: payload(1),
    ...over,
  };
}

function ioFor(fetchImpl: typeof fetch, over: Partial<Io & { git?: Git }> = {}) {
  let clock = 0;
  const out: string[] = [];
  const errs: string[] = [];
  const io: Io & { err: (line: string) => void } = {
    env: {
      LUPIN_URL: 'https://lupin.test',
      LUPIN_TOKEN: 'lup_secret',
      LUPIN_PROJECT: PROJECT,
      GITHUB_TOKEN: 'gh_secret',
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_API_URL: 'https://api.github.test',
    },
    cwd: 'C:\\repo',
    fetch: fetchImpl,
    out: (line) => out.push(line),
    err: (line) => errs.push(line),
    now: () => new Date(clock),
    sleep: async (ms) => {
      clock += ms;
    },
    ...over,
  };
  return { io, out, errs, advance: (ms: number) => (clock += ms) };
}

const changed = JSON.stringify([{ path: 'src/a.ts', status: 'modified', addedLines: [1, 2] }]);

function forgeAllProjects(checks: string[], url: URL, init: RequestInit): Response {
  if (init.method === 'GET' && url.pathname.endsWith('/check-runs')) {
    return new Response(JSON.stringify({ check_runs: [] }), { status: 200 });
  }
  checks.push(url.pathname);
  if (init.method === 'GET') return new Response('[]', { status: 200 });
  return new Response(JSON.stringify({ id: 1 }), { status: 200 });
}

function lupinAllProjects(url: URL, init: RequestInit): Response {
  if (url.pathname === '/api/v1/projects') {
    return new Response(
      JSON.stringify({
        projects: [
          { id: PROJECT, name: 'app', repoPath: 'C:\\repo' },
          { id: OTHER, name: 'api', repoPath: 'C:\\repo' },
        ],
      }),
      { status: 200 },
    );
  }
  if (init.method === 'POST') return new Response(JSON.stringify(answer()), { status: 200 });
  return new Response(
    JSON.stringify({
      ...answer(),
      verdict: 'passed',
      projects: [answer(), answer()],
      githubPayload: payload(2),
    }),
    { status: 200 },
  );
}

describe('parseWait', () => {
  it('reads a span with a unit, and milliseconds without one', () => {
    expect(parseWait('15m')).toBe(900_000);
    expect(parseWait('30s')).toBe(30_000);
    expect(parseWait('2h')).toBe(3_600_000);
    expect(parseWait('900000')).toBe(900_000);
    expect(parseWait(undefined)).toBe(900_000);
  });

  it('refuses a malformed or too-short wait', () => {
    expect(() => parseWait('soon')).toThrow(/--wait/u);
    expect(() => parseWait('0s')).toThrow(/at least 1s/u);
  });
});

describe('addedLinesFromDiff', () => {
  it('reads the new line numbers of each hunk, and ignores removed lines', () => {
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,0 +1,2 @@',
      '+one',
      '+two',
      '@@ -10 +12,1 @@',
      '-old',
      '+three',
    ].join('\n');
    expect(Object.fromEntries(addedLinesFromDiff(diff))).toEqual({ 'src/a.ts': [1, 2, 12] });
  });

  it('walks context lines, a hunk with no count, a CRLF and a removed file', () => {
    const diff = [
      'diff --git a/a.ts b/a.ts',
      '+++ b/a.ts',
      '@@ -1 +1,2 @@',
      '-old',
      '+new',
      ' context',
      'diff --git a/b.ts b/b.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      'diff --git a/c.ts b/c.ts',
      '+++ b/c.ts',
      '@@ -3 +3 @@',
      '+three',
      '',
    ].join('\r\n');
    expect(Object.fromEntries(addedLinesFromDiff(diff))).toEqual({ 'a.ts': [1], 'c.ts': [3] });
  });
  it('records nothing for a deleted file and keeps two files apart', () => {
    const diff = [
      'diff --git a/a.ts b/a.ts',
      '+++ b/a.ts',
      '@@ -1 +1 @@',
      '-x',
      '+y',
      'diff --git a/b.ts b/b.ts',
      '+++ /dev/null',
    ].join('\n');
    expect(Object.fromEntries(addedLinesFromDiff(diff))).toEqual({ 'a.ts': [1] });
  });
});

describe('lupin verdict', () => {
  it('posts the change once, prints the verdict, and exits 0 on a pass', async () => {
    const calls: Call[] = [];
    const fetchImpl = (async (url: URL, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(answer()), { status: 200 });
    }) as unknown as typeof fetch;
    const { io, out } = ioFor(fetchImpl);
    const code = await verdict(
      ['--branch', 'feature', '--commit', SHA, '--changed-files', changed],
      io,
    );
    expect(code).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url.pathname).toBe(`/api/v1/projects/${PROJECT}/branch-verdict`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(out.join('\n')).toMatch(/Branch verdict on feature/u);
    expect(JSON.stringify(calls[0]?.init.headers)).not.toContain('gh_secret');
  });

  it('polls while a head run is unfinished, then asks once more for the final payload', async () => {
    let posts = 0;
    let gets = 0;
    const fetchImpl = (async (url: URL, init: RequestInit) => {
      if (init.method === 'POST') {
        posts += 1;
        return new Response(
          JSON.stringify(posts === 1 ? answer({ pending: true, verdict: 'unknown' }) : answer()),
          {
            status: 200,
          },
        );
      }
      gets += 1;
      expect(url.searchParams.get('branch')).toBe('feature');
      return new Response(JSON.stringify(answer()), { status: 200 });
    }) as unknown as typeof fetch;
    const { io } = ioFor(fetchImpl);
    const code = await verdict(
      ['--branch', 'feature', '--commit', SHA, '--changed-files', changed],
      io,
    );
    expect(code).toBe(0);
    expect(gets).toBe(1);
    expect(posts).toBe(2);
  });

  it('times out with a failure naming the unfinished run, and exits 1', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify(
          answer({
            pending: true,
            verdict: 'unknown',
            tests: { runIds: ['run-still-going'], unfinished: 1 },
          }),
        ),
        { status: 200 },
      )) as unknown as typeof fetch;
    const { io, errs } = ioFor(fetchImpl);
    const code = await verdict(
      ['--branch', 'feature', '--commit', SHA, '--changed-files', changed, '--wait', '1s'],
      io,
    );
    expect(code).toBe(1);
    expect(errs.join(' ')).toMatch(/run-still-going/u);
  });

  it('posts a check and the comment to GitHub with the job token, never the Lupin token', async () => {
    const forge: Call[] = [];
    const fetchImpl = (async (url: URL, init: RequestInit) => {
      if (url.origin === 'https://api.github.test') {
        forge.push({ url, init });
        if (init.method === 'GET' && url.pathname.endsWith('/check-runs')) {
          return new Response(JSON.stringify({ check_runs: [] }), { status: 200 });
        }
        if (init.method === 'GET') return new Response('[]', { status: 200 });
        return new Response(JSON.stringify({ id: 1 }), { status: 200 });
      }
      expect(JSON.stringify(init.headers)).not.toContain('gh_secret');
      return new Response(
        JSON.stringify({
          ...answer(),
          githubPayload: {
            ...payload(1),
            comment: { marker: '<!-- lupin-branch-verdict -->', body: 'body' },
          },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const { io, out } = ioFor(fetchImpl);
    const code = await verdict(
      ['--branch', 'feature', '--commit', SHA, '--changed-files', changed, '--post', '--pr', '9'],
      io,
    );
    expect(code).toBe(0);
    const forgeText = forge.map((call) => JSON.stringify(call.init)).join(' ');
    expect(forgeText).not.toContain('lup_secret');
    expect(forgeText).toContain('gh_secret');
    expect(out.join('\n')).toMatch(/Posted the Lupin: app-0 \(created\)/u);
    expect(out.join('\n')).toMatch(/Posted the pull request comment \(created\)/u);
  });

  it('posts one check per project and one aggregate comment for --all-projects', async () => {
    const checks: string[] = [];
    const fetchImpl = (async (url: URL, init: RequestInit) =>
      url.origin === 'https://api.github.test'
        ? forgeAllProjects(checks, url, init)
        : lupinAllProjects(url, init)) as unknown as typeof fetch;
    const { io, out } = ioFor(fetchImpl);
    const code = await verdict(
      [
        '--all-projects',
        '--branch',
        'feature',
        '--commit',
        SHA,
        '--changed-files',
        changed,
        '--post',
        '--pr',
        '9',
      ],
      io,
    );
    expect(code).toBe(0);
    expect(out.join('\n')).toMatch(/Projects: app, api/u);
    expect(checks.filter((path) => path.endsWith('/check-runs'))).toHaveLength(2);
    expect(checks.some((path) => path.endsWith('/comments'))).toBe(true);
  });

  it('refuses --all-projects when no project is registered for this checkout', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ projects: [] }), { status: 200 })) as unknown as typeof fetch;
    const { io } = ioFor(fetchImpl);
    await expect(
      verdict(
        ['--all-projects', '--branch', 'feature', '--commit', SHA, '--changed-files', changed],
        io,
      ),
    ).rejects.toThrow(/No project is registered/u);
  });
});

describe("the verdict command's parsing and helper edges", () => {
  const command = (args: string[], overrides: Parameters<typeof ioFor>[1] = {}) => {
    const fetchImpl = (async () => {
      throw new Error('the command should not have reached the network');
    }) as unknown as typeof fetch;
    return ioFor(fetchImpl, overrides);
  };

  it('rejects a missing branch or commit before any request', async () => {
    const first = command([]);
    await expect(verdict(['--commit', SHA], first.io)).rejects.toThrow(/--branch is required/u);
    const second = command([]);
    await expect(verdict(['--branch', 'main'], second.io)).rejects.toThrow(/--commit is required/u);
  });

  it('reads the change from git when no changed-files are given, and fails with fetch-depth advice', async () => {
    const git = (async (args: string[]) => ({
      code: 0,
      stdout: args[1]?.includes('name-status')
        ? [
            'A\tsrc/new.ts',
            'M\tsrc/a.ts',
            'T\tsrc/b.ts',
            'D\tsrc/gone.ts',
            'R\tsrc/old.ts',
            'X\tsrc/x.ts',
          ].join('\n')
        : ['diff --git a/src/a.ts b/src/a.ts', '+++ b/src/a.ts', '@@ -1,0 +1 @@', '+one'].join(
            '\n',
          ),
    })) as never;
    const fetchImpl = (async () =>
      new Response(JSON.stringify(answer()), { status: 200 })) as unknown as typeof fetch;
    const { io } = ioFor(fetchImpl, { git });
    await expect(
      verdict(['--branch', 'main', '--commit', SHA, '--base', 'main'], io),
    ).resolves.toBe(0);

    const failed = command([], {
      git: (async () => ({ code: 1, stdout: '' })) as never,
    });
    await expect(
      verdict(['--branch', 'main', '--commit', SHA, '--base', 'main'], failed.io),
    ).rejects.toThrow(/fetch-depth: 0/u);
  });

  it('accepts a wrapped object, a file, stdin, and refuses each malformed shape', async () => {
    const wrapped = command([]);
    const fetchImpl = (async () =>
      new Response(JSON.stringify(answer()), { status: 200 })) as unknown as typeof fetch;
    const wrappedIo = ioFor(fetchImpl);
    await expect(
      verdict(
        [
          '--branch',
          'main',
          '--commit',
          SHA,
          '--changed-files',
          JSON.stringify({ changedFiles: JSON.parse(changed) }),
        ],
        wrappedIo.io,
      ),
    ).resolves.toBe(0);
    void wrapped;

    const dir = mkdtempSync(join(tmpdir(), 'lupin-verdict-'));
    const file = join(dir, 'changed.json');
    writeFileSync(file, changed, 'utf8');
    const fileIo = ioFor(fetchImpl);
    await expect(
      verdict(['--branch', 'main', '--commit', SHA, '--changed-files', file], fileIo.io),
    ).resolves.toBe(0);

    const stdinIo = ioFor(fetchImpl, { stdin: async () => changed });
    await expect(
      verdict(['--branch', 'main', '--commit', SHA, '--changed-files', '-'], stdinIo.io),
    ).resolves.toBe(0);

    const noStdin = command([]);
    await expect(
      verdict(['--branch', 'main', '--commit', SHA, '--changed-files', '-'], noStdin.io),
    ).rejects.toThrow(/standard input/u);

    for (const bad of [
      'not json',
      '"a string"',
      '{}',
      '{} ',
      '[1]',
      '[{"path":""}]',
      '[{"path":"a.ts","status":"edited"}]',
    ]) {
      const badIo = command([]);
      await expect(
        verdict(['--branch', 'main', '--commit', SHA, '--changed-files', bad], badIo.io),
      ).rejects.toThrow();
    }
  });

  it('prints JSON and exits on the verdict when the server renders no payload', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify(answer({ githubPayload: undefined })), {
        status: 200,
      })) as unknown as typeof fetch;
    const { io, out } = ioFor(fetchImpl);
    const code = await verdict(
      ['--branch', 'main', '--commit', SHA, '--changed-files', changed, '--json'],
      io,
    );
    expect(code).toBe(0);
    expect(JSON.parse(out.join('\n'))).toMatchObject({ verdict: 'passed' });

    const failedFetch = (async () =>
      new Response(JSON.stringify(answer({ verdict: 'failed', githubPayload: undefined })), {
        status: 200,
      })) as unknown as typeof fetch;
    const failedIo = ioFor(failedFetch);
    await expect(
      verdict(['--branch', 'main', '--commit', SHA, '--changed-files', changed], failedIo.io),
    ).resolves.toBe(1);

    const unknownFetch = (async () =>
      new Response(JSON.stringify(answer({ verdict: 'unknown', githubPayload: undefined })), {
        status: 200,
      })) as unknown as typeof fetch;
    const unknownIo = ioFor(unknownFetch);
    await expect(
      verdict(['--branch', 'main', '--commit', SHA, '--changed-files', changed], unknownIo.io),
    ).resolves.toBe(1);

    const noPayload = ioFor(fetchImpl, {});
    await expect(
      verdict(
        ['--branch', 'main', '--commit', SHA, '--changed-files', changed, '--post', '--pr', '9'],
        noPayload.io,
      ),
    ).resolves.toBe(3);
  });

  it('handles a timeout with no payload, and an aggregate timeout', async () => {
    const pending = answer({ pending: true, verdict: 'unknown', githubPayload: undefined });
    const pendingFetch = (async () =>
      new Response(JSON.stringify(pending), { status: 200 })) as unknown as typeof fetch;
    const { io: timeoutIo } = ioFor(pendingFetch);
    await expect(
      verdict(
        [
          '--branch',
          'main',
          '--commit',
          SHA,
          '--changed-files',
          changed,
          '--wait',
          '1s',
          '--post',
          '--pr',
          '9',
        ],
        timeoutIo,
      ),
    ).resolves.toBe(1);

    let calls = 0;
    const aggregateFetch = (async (url: URL, _init: RequestInit) => {
      if (url.pathname === '/api/v1/projects') {
        return new Response(
          JSON.stringify({
            projects: [null, { id: 'nope' }, { id: PROJECT, name: 'app', repoPath: 'C:\\repo' }],
          }),
          { status: 200 },
        );
      }
      calls += 1;
      return new Response(JSON.stringify({ ...pending, projects: [pending] }), { status: 200 });
    }) as unknown as typeof fetch;
    const aggregate = ioFor(aggregateFetch);
    await expect(
      verdict(
        [
          '--all-projects',
          '--branch',
          'main',
          '--commit',
          SHA,
          '--changed-files',
          changed,
          '--wait',
          '1s',
        ],
        aggregate.io,
      ),
    ).resolves.toBe(1);
    expect(calls).toBeGreaterThan(0);
  });

  it('prints the pass sentence when the server sent no payload and no reasons', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify(answer({ githubPayload: undefined, reasons: [] })), {
        status: 200,
      })) as unknown as typeof fetch;
    const { io, out } = ioFor(fetchImpl);
    const code = await verdict(
      ['--branch', 'main', '--commit', SHA, '--changed-files', changed],
      io,
    );
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('Every check passed.');
  });

  it('refuses a changed-files file it cannot read', async () => {
    const { io } = command([]);
    await expect(
      verdict(['--branch', 'main', '--commit', SHA, '--changed-files', 'missing.json'], io),
    ).rejects.toThrow(/Cannot read/u);
  });

  it('uses the real sleep when none is injected, and still times out', async () => {
    const pending = answer({ pending: true, verdict: 'unknown', githubPayload: undefined });
    const fetchImpl = (async () =>
      new Response(JSON.stringify(pending), { status: 200 })) as unknown as typeof fetch;
    const { io } = ioFor(fetchImpl, { sleep: undefined, now: () => new Date(Date.now()) });
    await expect(
      verdict(
        ['--branch', 'main', '--commit', SHA, '--changed-files', changed, '--wait', '1s'],
        io,
      ),
    ).resolves.toBe(1);
  });

  it('keeps a name-status row with an empty path and an empty diff out of the change', async () => {
    const git = (async (args: string[]) => ({
      code: 0,
      stdout: args[1]?.includes('name-status') ? 'A\t\n' : '',
    })) as never;
    const { io } = command([]);
    const files = await changedFilesFromGit(io, 'main', git);
    expect(files).toEqual([{ path: '', status: 'added' }]);
  });
  it('survives a null answer, a non-array reasons field and a malformed check', async () => {
    for (const body of [
      null,
      {
        ...answer(),
        reasons: 'not-an-array',
        githubPayload: { checks: [null, { name: 'x', conclusion: 7 }] },
      },
      { ...answer({ pending: true, verdict: 'unknown' }), tests: { runIds: [], unfinished: 1 } },
    ]) {
      const fetchImpl = (async () =>
        new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
      const { io } = ioFor(fetchImpl);
      await expect(
        verdict(
          ['--branch', 'main', '--commit', SHA, '--changed-files', changed, '--wait', '1s'],
          io,
        ),
      ).resolves.toBeTypeOf('number');
    }
  });
  it('refuses a project list that is not a list, and rows that do not match', async () => {
    for (const listed of [
      null,
      { projects: 'nope' },
      { projects: [{ id: PROJECT, name: 'app' }] },
      { projects: [{ id: PROJECT, name: 'app', repoPath: 'D:\\other' }] },
    ]) {
      const fetchImpl = (async () =>
        new Response(JSON.stringify(listed), { status: 200 })) as unknown as typeof fetch;
      const { io } = ioFor(fetchImpl);
      await expect(
        verdict(
          ['--all-projects', '--branch', 'main', '--commit', SHA, '--changed-files', changed],
          io,
        ),
      ).rejects.toThrow(/No project is registered/u);
    }
  });
});

describe('the verdict helpers', () => {
  it('marks a timeout payload as a failure and names the run', async () => {
    const payload = markTimeout(
      { checks: [{ output: { summary: 'old' } }, null, 'not-a-check'] },
      'run-9',
    );
    expect(JSON.stringify(payload)).toContain('run-9');
    expect(JSON.stringify(payload)).toContain('"conclusion":"failure"');
    expect(markTimeout(null, null)).toBeNull();
    expect(markTimeout({ checks: 'nope' }, null)).toEqual({ checks: 'nope' });
    expect(markTimeout({ checks: [{ output: null }] }, null)).toMatchObject({
      checks: [
        { conclusion: 'failure', output: { summary: expect.stringContaining('Timed out') } },
      ],
    });
  });

  it('reads an unfinished run only from a string id', () => {
    expect(unfinishedRun(null)).toBeNull();
    expect(unfinishedRun({ tests: { runIds: [] } })).toBeNull();
    expect(unfinishedRun({ tests: { runIds: [7] } })).toBeNull();
    expect(unfinishedRun({ tests: { runIds: ['run-1'] } })).toBe('run-1');
  });
});
