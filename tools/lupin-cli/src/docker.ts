import { spawnSync } from 'node:child_process';

/**
 * The docker invocation shared by the commands that need one. A command passes `runTool` in
 * tests; the default is the host's docker, and a failure returns a status rather than
 * throwing so the caller can name what went wrong.
 */
export type ToolCommand = (args: readonly string[]) => {
  status: number;
  stdout: string;
  stderr: string;
};

export interface DockerIo {
  runTool?: ToolCommand;
}

export function dockerRun(
  io: DockerIo,
  args: readonly string[],
): { status: number; stdout: string; stderr: string } {
  if (io.runTool !== undefined) return io.runTool(args);
  const result = spawnSync('docker', [...args], { encoding: 'utf8' });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}
