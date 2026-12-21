import { spawn } from 'node:child_process';
import { RunnerConfigurationError } from '../execution.js';
import {
  collectOutput,
  type BackendResult,
  type BackendRunRequest,
  type ExecutionBackend,
} from './backend.js';

/**
 * The host backend: the job runs in the runner's own process tree.
 *
 * This is the backend every existing adapter already uses; the class gives it a name so a
 * recipe can select it explicitly and so a runner can say which isolation it actually offers.
 * It is the weaker isolation (`process`, not `container`) and it says so.
 */
export class HostBackend implements ExecutionBackend {
  readonly name = 'host' as const;
  readonly capabilities = {
    isolation: 'process' as const,
    platforms: ['linux', 'win32', 'darwin'] as NodeJS.Platform[],
    network: true,
  };

  async run(request: BackendRunRequest): Promise<BackendResult> {
    if (request.network !== undefined) {
      throw new RunnerConfigurationError(
        'The host backend cannot enforce a network policy; use the container backend',
      );
    }
    if (request.entrypoint !== undefined) {
      throw new RunnerConfigurationError('An entrypoint override is a container-only option');
    }
    const [file, ...args] = request.argv;
    if (file === undefined) throw new Error('a host run needs an argv');
    const child = spawn(file, args, {
      cwd: request.cwd,
      env: { ...request.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      // A POSIX process group lets the kill below reach children; Windows uses taskkill /t.
      detached: process.platform !== 'win32',
    });
    const kill = () => killTree(child);
    const timer = setTimeout(kill, request.timeoutMs);
    request.signal.addEventListener('abort', kill, { once: true });
    try {
      return await collectOutput(child);
    } finally {
      clearTimeout(timer);
      request.signal.removeEventListener('abort', kill);
    }
  }
}

/** Kill a process and its children, on both platforms the runner ships for. */
function killTree(child: ReturnType<typeof spawn>): void {
  if (child.pid === undefined || child.killed) return;
  if (process.platform === 'win32') {
    // `taskkill` is spawned asynchronously and can miss a child that is still starting; kill
    // the direct child as well so a deadline under host load cannot be missed.
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' }).on(
      'error',
      () => child.kill(),
    );
    child.kill();
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}
