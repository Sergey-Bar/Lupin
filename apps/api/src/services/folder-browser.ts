import { opendir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { homedir } from 'node:os';
import { DomainError, ErrorCode } from '../errors/domain-error.js';

/** Installation-admin only: directory names, never file contents or shell commands. */
export async function browseFolders(requested?: string) {
  const input = requested?.trim() || homedir();
  if (!path.isAbsolute(input) || input.includes('\0'))
    throw new DomainError(ErrorCode.INVALID_REQUEST_BODY, 'Choose an absolute folder path.');
  try {
    const current = await realpath(input);
    const directory = await opendir(current);
    const folders: Array<{ name: string; path: string }> = [];
    let truncated = false;
    for await (const entry of directory) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      if (folders.length === 1000) {
        truncated = true;
        break;
      }
      folders.push({ name: entry.name, path: path.join(current, entry.name) });
    }
    folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const candidates =
      process.platform === 'win32'
        ? Array.from({ length: 26 }, (_, i) => `${String.fromCharCode(65 + i)}:\\`)
        : ['/'];
    const roots = (
      await Promise.all(
        candidates.map(async (root) => {
          try {
            return (await stat(root)).isDirectory() ? root : null;
          } catch {
            return null;
          }
        }),
      )
    ).filter((root): root is string => root !== null);
    const parent = path.dirname(current);
    return { path: current, parent: parent === current ? null : parent, roots, folders, truncated };
  } catch {
    throw new DomainError(
      ErrorCode.INVALID_REQUEST_BODY,
      'This folder is unavailable or cannot be read. Choose another folder.',
    );
  }
}
