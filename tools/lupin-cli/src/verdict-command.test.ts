import { describe, expect, it } from 'vitest';
import type { Io } from './commands.js';
import { verdict, addedLinesFromDiff, parseWait } from './verdict-command.js';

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

function ioFor(fetchImpl: typeof fetch, over: Partial<Io> = {}) {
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
