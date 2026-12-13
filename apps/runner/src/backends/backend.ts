import { spawn } from 'node:child_process';
import type { ToolNetworkPolicy, ToolWorkspaceMode } from '@lupin/shared-contracts';
import { RunnerConfigurationError } from '../execution.js';

/**
 * The execution backend seam (plan task 3.1).
 *
 * A backend answers one question: **where** does a job's process run? `host` runs it in the
 * runner's own process tree; `container` runs one container per job with the limits and the
 * isolation the plan requires. The seam exists so the recipe executor (task 3.4) can name a
 * backend without a tool-specific branch, and so a runner can refuse a backend it does not
 * have instead of silently using a weaker one.
 *
 * The selection is deliberately not a fallback: a job that asks for `container` on a runner
 * with only `host` is a configuration failure. Downgrading is the failure mode this interface
 * exists to prevent.
 */

export type BackendName = 'host' | 'container';
export type Isolation = 'none' | 'process' | 'container';

export interface BackendCapabilities {
  readonly isolation: Isolation;
  /** The platforms this backend can run on. */
  readonly platforms: readonly NodeJS.Platform[];
  /** Whether a job on this backend may reach the network. */
  readonly network: boolean;
}

export interface BackendMount {
  readonly source: string;
  readonly target: string;
  readonly readOnly: boolean;
}

export interface BackendLimits {
  readonly cpus?: number;
  readonly memoryMb?: number;
  readonly pids?: number;
}

export interface BackendRunRequest {
  /** The argv to run. Never a shell string: nothing here is interpreted by a shell. */
  readonly argv: readonly string[];
  /** The OCI image, digest-pinned, for a container backend. Ignored by `host`. */
  readonly image?: string;
  /** A container entrypoint override, for an image whose default would swallow argv. */
  readonly entrypoint?: string;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly mounts: readonly BackendMount[];
  readonly limits?: BackendLimits;
  /** The recipe's network policy. Absent keeps the backend's legacy behaviour. */
  readonly network?: ToolNetworkPolicy;
  /** Whether the workspace mount is a writable copy or a read-only mount. */
  readonly workspaceMode?: ToolWorkspaceMode;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}

export interface BackendResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ExecutionBackend {
  readonly name: BackendName;
  readonly capabilities: BackendCapabilities;
  run(request: BackendRunRequest): Promise<BackendResult>;
}

/**
 * The backend a job asks for, or the host backend when it asks for none.
 *
 * A named backend that this runner does not have is refused: the message names the backend and
 * the ones the runner does have, so an operator can fix the recipe rather than wonder why the
 * job ran somewhere else. `undefined` is the documented default, and it is the only default.
 *
 * @param requested the backend the recipe names
 * @param available the backends this runner constructed
 */
export function selectBackend(
  requested: unknown,
  available: readonly ExecutionBackend[],
): ExecutionBackend {
  if (requested === undefined || requested === null) {
    const host = available.find((backend) => backend.name === 'host');
    if (host === undefined) {
      throw new RunnerConfigurationError('This runner has no host backend');
    }
    return host;
  }
  if (typeof requested !== 'string') {
    throw new RunnerConfigurationError('A job may name at most one execution backend');
  }
  const backend = available.find((candidate) => candidate.name === requested);
  if (backend === undefined) {
    const names = available.map((candidate) => candidate.name).join(', ');
    throw new RunnerConfigurationError(
      `This runner does not have the \`${requested}\` backend; it has ${names}`,
    );
  }
  return backend;
}

/** A process result with the last bytes of output, so an error path still says something. */
export function collectOutput(child: ReturnType<typeof spawn>): Promise<BackendResult> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = `${stdout}${chunk.toString('utf8')}`.slice(-65_536);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-65_536);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ exitCode: code, stdout, stderr }));
  });
}
