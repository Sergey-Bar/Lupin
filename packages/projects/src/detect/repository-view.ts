import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';

/**
 * The walk's ceilings.
 *
 * A repository is untrusted input. The walk used to be unbounded in entries and depth, and
 * `read` loaded whatever file it was asked for, so a checkout with a large tree or a
 * multi-gigabyte manifest forced unbounded memory and time on project registration and
 * `POST /health/scan`. The agent-config scan already bounds the same work; this is that
 * shape for the port every detector reads through.
 */
const MAX_WALK_ENTRIES = 100_000;
const MAX_WALK_DEPTH = 32;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** A tree the walk refuses rather than reads without bound. */
export class RepositoryViewLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepositoryViewLimitError';
  }
}

/** Whether `target` is the root or inside it, by path segments rather than by prefix. */
function within(root: string, target: string): boolean {
  return target === root || target.startsWith(`${root}${path.sep}`);
}

/**
 * The only I/O the detector is allowed to do, behind one port.
 *
 * Two reasons it is a port rather than a direct `node:fs` call. A detector that
 * reads the filesystem itself can only be tested by writing fixture directories
 * that a `git clean` can remove and that jscpd counts as source; and the W0 exit
 * criterion is one fixture repository *per ecosystem*, which is eight
 * directories whose only contents are a manifest and a lockfile. Reading through
 * a literal map of file contents makes that fixture the test data itself, which
 * is also readable when the assertion fails.
 */
export interface RepositoryView {
  /** Every file path in the repository, repo-relative with POSIX separators. */
  paths(): Promise<readonly string[]>;
  /** File contents, or `null` when the repository does not contain it. */
  read(relativePath: string): Promise<string | null>;
}

/** The ceilings a caller may lower; a repository is untrusted input either way. */
export interface RepositoryViewLimits {
  maxEntries: number;
  maxDepth: number;
  maxFileBytes: number;
}

const DEFAULT_LIMITS: RepositoryViewLimits = {
  maxEntries: MAX_WALK_ENTRIES,
  maxDepth: MAX_WALK_DEPTH,
  maxFileBytes: MAX_FILE_BYTES,
};

/** Walks `root` and reads from disk. The only implementation product code uses. */
export function fileSystemView(
  root: string,
  ignore: readonly string[] = DEFAULT_IGNORED,
  /**
   * Dot-directories the walk descends into anyway.
   *
   * Every dot-directory is skipped by default, which is right for the detector — `.git`
   * is the largest directory in most checkouts and holds no manifest. The repository
   * scan needs two of them: `.github` is where CI, Dependabot and CodeQL are declared,
   * and `.husky` is where the pre-commit gates are. Naming them is narrower than a flag.
   */
  dotDirectories: readonly string[] = [],
  /**
   * Lowered ceilings, for a caller that knows its repositories and for the tests that
   * exercise the refusal without creating a hundred thousand files. A caller cannot raise
   * them past the constants above.
   */
  limits: Partial<RepositoryViewLimits> = {},
): RepositoryView {
  const cap: RepositoryViewLimits = { ...DEFAULT_LIMITS, ...limits };
  const absolute = path.resolve(root);
  const rootLength = absolute.length + 1;
  const collect = (
    entries: Dirent[],
    current: { directory: string; depth: number },
    found: string[],
    stack: Array<{ directory: string; depth: number }>,
  ): void => {
    for (const entry of entries) {
      // A committed symlink is neither a directory nor a file to `readdir`, so the
      // walk used to push it as a file and `read` followed it out of the checkout.
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current.directory, entry.name);
      if (entry.isDirectory()) {
        if (shouldDescend(entry.name, ignore, dotDirectories)) {
          stack.push({ directory: full, depth: current.depth + 1 });
        }
        continue;
      }
      if (entry.isFile()) {
        found.push(full.slice(rootLength).split(path.sep).join('/'));
      }
    }
  };
  const walk = async (): Promise<readonly string[]> => {
    const found: string[] = [];
    const stack: Array<{ directory: string; depth: number }> = [{ directory: absolute, depth: 0 }];
    let seen = 0;
    while (stack.length > 0) {
      const current = stack.pop() as { directory: string; depth: number };
      if (current.depth > cap.maxDepth) {
        throw new RepositoryViewLimitError(
          `the repository tree depth exceeds ${String(cap.maxDepth)} levels; refusing to walk it`,
        );
      }
      const entries = await readdir(current.directory, { withFileTypes: true });
      seen += entries.length;
      if (seen > cap.maxEntries) {
        throw new RepositoryViewLimitError(
          `the repository tree has more than ${String(cap.maxEntries)} entries; refusing to walk it`,
        );
      }
      collect(entries, current, found, stack);
    }
    // Sorted so two runs over the same tree produce the same proposal, which
    // is what lets a profile be compared rather than merely re-read.
    return found.sort();
  };
  return {
    paths: walk,
    async read(relativePath) {
      // `path.resolve` refuses to be confined by `absolute` when the caller passes an
      // absolute path, so containment is checked before the read and again after the
      // link resolution: a link in the middle of the path can leave the root even when
      // the final segment is a regular file.
      const target = path.resolve(absolute, relativePath);
      if (!within(absolute, target)) return null;
      try {
        const stats = await lstat(target);
        if (!stats.isFile() || stats.size > cap.maxFileBytes) return null;
        const real = await realpath(target);
        if (!within(absolute, real)) return null;
        return await readFile(real, 'utf8');
      } catch {
        return null;
      }
    },
  };
}

/** A directory is walked unless it is ignored, or hidden and not named as one to include. */
function shouldDescend(
  name: string,
  ignore: readonly string[],
  dotDirectories: readonly string[],
): boolean {
  if (ignore.includes(name)) return false;
  return !name.startsWith('.') || dotDirectories.includes(name);
}
/**
 * Directories the walk does not descend into.
 *
 * Not a `.gitignore` implementation and not one either: these are the four
 * directories whose contents are never a manifest and are always large —
 * `node_modules` above all, where a walk of a real Node repository would read
 * tens of thousands of files to find one `package.json`.
 */
export const DEFAULT_IGNORED: readonly string[] = [
  'node_modules',
  'vendor',
  'target',
  'build',
  'dist',
  'venv',
  '__pycache__',
] as const;

/** A `RepositoryView` over a literal map, for a fixture held in the test file. */
export function literalView(files: Readonly<Record<string, string>>): RepositoryView {
  return {
    async paths() {
      return Object.keys(files).sort();
    },
    async read(relativePath) {
      return files[relativePath] ?? null;
    },
  };
}
