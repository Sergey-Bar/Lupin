import { beforeEach, describe, expect, it, vi } from 'vitest';

const { spawnSync } = vi.hoisted(() => ({ spawnSync: vi.fn() }));

vi.mock('node:child_process', () => ({ spawnSync }));

import { probeDocker } from './tools-command.js';

describe('the Docker probe', () => {
  beforeEach(() => spawnSync.mockReset());

  it('reports the server version when Docker answers', () => {
    spawnSync.mockReturnValue({ error: undefined, status: 0, stdout: '27.0.1\n', stderr: '' });
    expect(probeDocker()).toEqual({ ok: true, detail: 'Docker server 27.0.1' });
  });

  it('reports a probe that could not start', () => {
    spawnSync.mockReturnValue({
      error: new Error('spawn docker ENOENT'),
      status: null,
      stdout: '',
    });
    expect(probeDocker()).toEqual({ ok: false, detail: 'spawn docker ENOENT' });
  });

  it('reports a daemon that refused, and an answer with no version', () => {
    spawnSync.mockReturnValue({ error: undefined, status: 1, stdout: '', stderr: ' no daemon ' });
    expect(probeDocker()).toEqual({ ok: false, detail: 'no daemon' });

    spawnSync.mockReturnValue({ error: undefined, status: 0, stdout: '  \n', stderr: '' });
    expect(probeDocker()).toEqual({
      ok: false,
      detail: 'docker answered without a server version',
    });
  });
});
