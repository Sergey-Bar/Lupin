import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunnerConfigurationError } from '../execution.js';
import {
  selectBackend,
  type BackendCapabilities,
  type BackendResult,
  type BackendRunRequest,
  type ExecutionBackend,
} from './backend.js';
import { HostBackend } from './host-backend.js';
import { ContainerBackend, containerArgs } from './container-backend.js';

const host = new HostBackend();
const container = new ContainerBackend({ solo: false });

const request = (overrides: Partial<BackendRunRequest> = {}): BackendRunRequest => ({
  argv: ['node', '-e', 'console.log(1)'],
  cwd: process.cwd(),
  env: {},
  mounts: [],
  timeoutMs: 5_000,
  signal: new AbortController().signal,
  ...overrides,
});

const fake = (name: 'host' | 'container'): ExecutionBackend => ({
  name,
  capabilities: {
    isolation: name === 'host' ? 'process' : 'container',
    platforms: ['linux'],
    network: name === 'host',
  } as BackendCapabilities,
  run: async (): Promise<BackendResult> => ({ exitCode: 0, stdout: '', stderr: '' }),
});

describe('backend selection', () => {
  it('defaults to host and refuses a backend this runner does not have', () => {
    expect(selectBackend(undefined, [fake('host')]).name).toBe('host');
    expect(() => selectBackend('container', [fake('host')])).toThrow(RunnerConfigurationError);
    expect(selectBackend('container', [fake('host'), fake('container')]).name).toBe('container');
    expect(() => selectBackend(7, [fake('host')])).toThrow(RunnerConfigurationError);
  });

  it('offers the isolation each backend really has', () => {
    expect(host.capabilities.isolation).toBe('process');
    expect(container.capabilities.isolation).toBe('container');
    expect(container.capabilities.network).toBe(false);
  });
});

describe('the container argv', () => {
  const digest = `node@sha256:${'a'.repeat(64)}`;

  it('refuses an image without a digest outside solo mode', () => {
    expect(() => containerArgs(request({ image: 'node:24' }), 'node:24', { solo: false })).toThrow(
      RunnerConfigurationError,
    );
    expect(containerArgs(request({ image: 'node:24' }), 'node:24', { solo: true })).toContain(
      'node:24',
    );
  });

  it('drops capabilities, removes the network and mounts the workspace read-only', () => {
    const args = containerArgs(
      request({
        image: digest,
        mounts: [
          { source: '/tmp/workspace', target: '/work', readOnly: true },
          { source: '/tmp/artifacts', target: '/out', readOnly: false },
        ],
        limits: { cpus: 1, memoryMb: 512, pids: 128 },
      }),
      digest,
      { solo: false },
    );
    expect(args).toEqual(expect.arrayContaining(['--network', 'none']));
    expect(args).toEqual(expect.arrayContaining(['--cap-drop', 'ALL']));
    expect(args).toEqual(expect.arrayContaining(['--read-only']));
    expect(args).toEqual(expect.arrayContaining(['--user', '65532:65532']));
    expect(args).toEqual(expect.arrayContaining(['--pids-limit', '128']));
    expect(args).toEqual(expect.arrayContaining(['--volume', '/tmp/workspace:/work:ro']));
    expect(args).toEqual(expect.arrayContaining(['--volume', '/tmp/artifacts:/out']));
    expect(args.slice(-4)).toEqual([digest, 'node', '-e', 'console.log(1)']);
  });

  it('maps the declared network policy and refuses an unconfigured one', () => {
    const networks = {
      internal: 'lupin-job-internal',
      'egress-allowlist': 'lupin-job-egress',
    } as const;
    expect(
      containerArgs(request({ image: digest, network: 'none' }), digest, { solo: false }),
    ).toEqual(expect.arrayContaining(['--network', 'none']));
    expect(
      containerArgs(request({ image: digest, network: 'internal' }), digest, {
        solo: false,
        networks,
      }),
    ).toEqual(expect.arrayContaining(['--network', 'lupin-job-internal']));
    expect(
      containerArgs(request({ image: digest, network: 'egress-allowlist' }), digest, {
        solo: false,
        networks,
      }),
    ).toEqual(expect.arrayContaining(['--network', 'lupin-job-egress']));
    expect(() =>
      containerArgs(request({ image: digest, network: 'internal' }), digest, { solo: false }),
    ).toThrow(RunnerConfigurationError);
  });

  it('overrides the image entrypoint only when the request names one', () => {
    expect(
      containerArgs(request({ image: digest, entrypoint: 'sh' }), digest, { solo: false }),
    ).toEqual(expect.arrayContaining(['--entrypoint', 'sh']));
    expect(containerArgs(request({ image: digest }), digest, { solo: false })).not.toEqual(
      expect.arrayContaining(['--entrypoint']),
    );
  });

  it('makes /tmp world-writable inside the container', () => {
    // A distroless image ships a root-owned /tmp, and the job runs as 65532; Grype failed to
    // create a listing there in a real run until the tmpfs carried `mode=1777`.
    expect(containerArgs(request({ image: digest }), digest, { solo: false })).toContain(
      '/tmp:rw,noexec,nosuid,size=256m,mode=1777',
    );
  });

  it('honours the workspace mode for the /work mount', () => {
    const mounts = [
      { source: '/tmp/workspace', target: '/work', readOnly: true },
      { source: '/tmp/artifacts', target: '/out', readOnly: false },
    ];
    expect(
      containerArgs(request({ image: digest, mounts, workspaceMode: 'copy' }), digest, {
        solo: false,
      }),
    ).toEqual(expect.arrayContaining(['--volume', '/tmp/workspace:/work']));
    expect(
      containerArgs(request({ image: digest, mounts, workspaceMode: 'readonly' }), digest, {
        solo: false,
      }),
    ).toEqual(expect.arrayContaining(['--volume', '/tmp/workspace:/work:ro']));
  });

  it('refuses a mount that would replace the root filesystem', () => {
    expect(() =>
      containerArgs(
        request({ image: digest, mounts: [{ source: '/', target: '/', readOnly: false }] }),
        digest,
        {
          solo: false,
        },
      ),
    ).toThrow(RunnerConfigurationError);
  });
});

describe('the host backend', () => {
  it('runs an argv without a shell and returns its output', async () => {
    const result = await host.run(
      request({
        argv: [process.execPath, '-e', 'process.stdout.write("ok"); process.stderr.write("e")'],
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('ok');
    expect(result.stderr).toBe('e');
  });

  it('refuses a network policy it cannot enforce, and a container-only entrypoint', async () => {
    await expect(host.run(request({ network: 'none' }))).rejects.toBeInstanceOf(
      RunnerConfigurationError,
    );
    await expect(host.run(request({ entrypoint: 'sh' }))).rejects.toBeInstanceOf(
      RunnerConfigurationError,
    );
  });

  it('kills the process tree at the deadline', async () => {
    const started = Date.now();
    const result = await host.run(
      request({
        argv: [process.execPath, '-e', 'setTimeout(() => {}, 5000)'],
        timeoutMs: 100,
      }),
    );
    expect(result.exitCode === null || result.exitCode !== 0).toBe(true);
    expect(Date.now() - started).toBeLessThan(4_000);
  });
});

describe('a backend that cannot start', () => {
  it('rejects the host run with the spawn error', async () => {
    await expect(host.run(request({ argv: ['lupin-definitely-not-a-binary'] }))).rejects.toThrow();
  });

  it('rejects the container run with the docker spawn error', async () => {
    const backend = new ContainerBackend({ solo: true, docker: 'lupin-definitely-not-docker' });
    await expect(backend.run(request({ image: 'node:24' }))).rejects.toThrow();
  });
});

describe('the container client at its deadline', () => {
  it('kills the docker client, not just the promises', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lupin-container-'));
    // `docker` is node here, and its first argument is a script called `run` that sleeps.
    writeFileSync(join(dir, 'run'), 'setTimeout(() => {}, 5000);');
    const backend = new ContainerBackend({ solo: true, docker: process.execPath });
    const started = Date.now();
    const result = await backend.run(request({ image: 'node:24', cwd: dir, timeoutMs: 150 }));
    expect(result.exitCode === null || result.exitCode !== 0).toBe(true);
    expect(Date.now() - started).toBeLessThan(4_000);
  });
});
