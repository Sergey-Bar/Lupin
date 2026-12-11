import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  collectOutput,
  type BackendResult,
  type BackendRunRequest,
  type ExecutionBackend,
} from './backend.js';
import { RunnerConfigurationError } from '../execution.js';

/**
 * The container backend: one container per job, with the isolation the plan describes.
 *
 * `containerArgs` is exported because it is the security boundary and is worth testing as a
 * list of flags rather than through Docker: a missing `--cap-drop ALL` or a writable root is a
 * test failure here, not something a reviewer has to spot in a long argv. The backend itself
 * is a thin `docker run`; the `docker` binary is injectable so the tests need no daemon.
 */

const DIGEST = /@sha256:[a-f0-9]{64}$/u;

export interface ContainerOptions {
  /** Solo mode allows a tag beside a digest; otherwise the digest is mandatory. */
  readonly solo: boolean;
  readonly docker?: string;
}

/** The resource limits as docker flags; a limit not given adds nothing. */
function limitArgs(limits: BackendRunRequest['limits']): string[] {
  const args: string[] = [];
  if (limits?.cpus !== undefined) args.push('--cpus', String(limits.cpus));
  if (limits?.memoryMb !== undefined) args.push('--memory', `${String(limits.memoryMb)}m`);
  if (limits?.pids !== undefined) args.push('--pids-limit', String(limits.pids));
  return args;
}

/** One mount as a `--volume` value; a mount over the root filesystem is refused. */
function volumeArg(mount: BackendRunRequest['mounts'][number]): string {
  if (mount.target === '/' || mount.target === '') {
    throw new RunnerConfigurationError('A container mount may not replace the root filesystem');
  }
  return `${mount.source}:${mount.target}${mount.readOnly ? ':ro' : ''}`;
}

/**
 * The argv for one isolated run.
 *
 * The root filesystem is read-only, the workspace is mounted read-only, only the output
 * directory is writable, the network is `none`, all capabilities are dropped and the process
 * is non-root. Limits are applied only when the recipe set them; the defaults are the ones the
 * plan names, not "unlimited".
 *
 * @param request the run
 * @param image the OCI image
 * @param options solo decides whether a tag without a digest is allowed
 */
export function containerArgs(
  request: BackendRunRequest,
  image: string,
  options: ContainerOptions,
): string[] {
  if (image.trim() === '') throw new RunnerConfigurationError('A container run needs an image');
  if (!DIGEST.test(image) && !options.solo) {
    throw new RunnerConfigurationError(
      'A container recipe must name its image by digest (@sha256:...) outside solo mode',
    );
  }
  const args = [
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    '65532:65532',
    '--workdir',
    '/work',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,size=64m',
  ];
  args.push(...limitArgs(request.limits));
  for (const mount of request.mounts) args.push('--volume', volumeArg(mount));
  for (const [key, value] of Object.entries(request.env)) {
    args.push('--env', `${key}=${value}`);
  }
  args.push(image, ...request.argv);
  return args;
}

export class ContainerBackend implements ExecutionBackend {
  readonly name = 'container' as const;
  readonly capabilities = {
    isolation: 'container' as const,
    platforms: ['linux', 'win32'] as NodeJS.Platform[],
    network: false,
  };

  constructor(private readonly options: ContainerOptions) {}

  async run(request: BackendRunRequest): Promise<BackendResult> {
    const image = request.image;
    if (image === undefined) {
      throw new RunnerConfigurationError('A container run needs an image');
    }
    const args = containerArgs(request, image, this.options);
    // A name lets the deadline kill the container as well as the client. SIGTERM to the
    // client is not enough on every platform: the client can die while the container lives.
    const name = `lupin-job-${String(process.pid)}-${randomUUID().slice(0, 8)}`;
    args.splice(2, 0, '--name', name);
    const docker = this.options.docker ?? 'docker';
    const child = spawn(docker, args, {
      cwd: request.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const kill = () => {
      child.kill('SIGTERM');
      if (this.options.docker === undefined) {
        spawn(docker, ['kill', name], { stdio: 'ignore', windowsHide: true });
      }
    };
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
