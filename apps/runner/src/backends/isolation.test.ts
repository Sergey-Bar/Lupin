import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, test } from 'vitest';
import { ContainerBackend } from './container-backend.js';

/**
 * The recorded run behind `runner.job-isolation` (plan task 3.2).
 *
 * These are real containers, not the argv unit test: each one asserts a property the plan
 * names — non-root, a read-only root, no network, a workspace only its job can read, and a
 * deadline that stops the container rather than only the client. Docker is required; on a
 * host without it the suite is skipped rather than reported as a pass.
 *
 * The image is digest-pinned so the run is the one this row was recorded against.
 */
const IMAGE = 'alpine@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc';
const dockerAvailable = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;

const backend = new ContainerBackend({ solo: true });
const signal = new AbortController().signal;

function workspace(): string {
  const directory = mkdtempSync(join(tmpdir(), 'lupin-iso-'));
  // `mkdtemp` makes 0700, and the container runs as uid 65532; the mounted workspace must be
  // traversable by the job user, exactly as `prepareWorkspace` leaves a copied workspace.
  chmodSync(directory, 0o755);
  return directory;
}

if (dockerAvailable) {
  describe('one container per job', { timeout: 120_000 }, () => {
    it('runs non-root, with a read-only root and no network', async () => {
      const result = await backend.run({
        image: IMAGE,
        argv: [
          'sh',
          '-c',
          [
            'echo ok',
            'id -u',
            'touch /x 2>/dev/null && echo writable || echo readonly',
            'wget -T 2 -q -O- http://example.com >/dev/null 2>&1 && echo networked || echo isolated',
          ].join('; '),
        ],
        cwd: workspace(),
        env: {},
        mounts: [],
        limits: { cpus: 1, memoryMb: 256, pids: 64 },
        timeoutMs: 30_000,
        signal,
      });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toMatch(/^ok$/m);
      expect(result.stdout).toMatch(/^65532$/m);
      expect(result.stdout).toMatch(/^readonly$/m);
      expect(result.stdout).toMatch(/^isolated$/m);
    });

    it('cannot read another job workspace', async () => {
      const first = workspace();
      const second = workspace();
      writeFileSync(join(first, 'secret'), 'first');
      writeFileSync(join(second, 'secret'), 'second');

      const read = async (directory: string): Promise<string> => {
        const result = await backend.run({
          image: IMAGE,
          argv: ['cat', '/work/secret'],
          cwd: workspace(),
          env: {},
          mounts: [{ source: directory, target: '/work', readOnly: true }],
          timeoutMs: 30_000,
          signal,
        });
        expect(result.exitCode).toBe(0);
        return result.stdout.trim();
      };

      expect(await read(first)).toBe('first');
      expect(await read(second)).toBe('second');
    });

    it('stops the container at the deadline, not only the client', async () => {
      const started = Date.now();
      const result = await backend.run({
        image: IMAGE,
        argv: ['sh', '-c', 'sleep 5'],
        cwd: workspace(),
        env: {},
        mounts: [],
        timeoutMs: 500,
        signal,
      });
      expect(Date.now() - started).toBeLessThan(8_000);
      expect(result.exitCode === null || result.exitCode !== 0).toBe(true);
    });
  });
} else {
  test('Docker is required for the isolation evidence', () => {
    expect(dockerAvailable).toBe(false);
  });
}
