import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/**
 * The test and CI files a repository carries, collected for `POST /health/test-hygiene`.
 *
 * **One list, held twice on purpose, and tested to agree.** The CLI ships with no dependency,
 * so it cannot import `TEST_HYGIENE_PATHS` from `@lupin/projects`; `units.test.ts` fails if the
 * two lists, or the two limits, ever differ. The server applies its own list again and reports
 * what it ignored, so a disagreement could only send a file the server then drops — never scan
 * one it would not.
 */
export const TEST_HYGIENE_PATHS: readonly string[] = Object.freeze([
  '**/*.test.*',
  '**/*.spec.*',
  '**/*.cy.*',
  '**/*_test.*',
  '**/test_*.py',
  '**/*Test.java',
  '**/*Tests.java',
  '**/*IT.java',
  '**/*Test.kt',
  '**/*Tests.kt',
  '**/*Test.cs',
  '**/*Tests.cs',
  '**/*Test.scala',
  '**/conftest.py',
  '**/__tests__/**',
  '**/test/**',
  '**/tests/**',
  '**/spec/**',
  '**/specs/**',
  '**/e2e/**',
  '.github/workflows/*.yml',
  '.github/workflows/*.yaml',
  '.github/actions/*/action.yml',
  '.github/actions/*/action.yaml',
  '.circleci/**',
  '**/.gitlab-ci.yml',
  '**/Jenkinsfile',
  '**/azure-pipelines.yml',
  '**/azure-pipelines.yaml',
  '**/bitbucket-pipelines.yml',
  '**/bitbucket-pipelines.yaml',
  '**/.travis.yml',
  '**/.travis.yaml',
]);

export const MAX_TEST_HYGIENE_FILES = 500;
export const MAX_TEST_HYGIENE_FILE_BYTES = 256 * 1024;

/** Directories never walked: dependencies, build output and VCS metadata are not the repository's. */
const SKIPPED = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.turbo', '.next']);
const MAX_DEPTH = 12;

function compile(pattern: string): RegExp {
  const segments = pattern.toLowerCase().split('/');
  let source = '';
  segments.forEach((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === '**') {
      source += last ? '.*' : '(?:[^/]+/)*';
      return;
    }
    const escaped = segment
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&'))
      .join('[^/]*');
    source += last ? escaped : `${escaped}/`;
  });
  return new RegExp(`^${source}$`, 'u');
}

const MATCHERS = TEST_HYGIENE_PATHS.map(compile);

/** Whether a repository-relative path is test or CI source. Case-insensitive. */
export function isTestHygienePath(relative: string): boolean {
  const normal = relative
    .replace(/\\/gu, '/')
    .replace(/^(?:\.\/)+/u, '')
    .toLowerCase();
  return MATCHERS.some((matcher) => matcher.test(normal));
}

export interface CollectedTestHygieneFiles {
  files: Array<{ path: string; text: string }>;
  /** Paths that matched and were not sent: over the size limit, or past the file limit. */
  skipped: string[];
}

async function walkEntry(
  root: string,
  relative: string,
  depth: number,
  entry: Dirent,
  found: string[],
): Promise<void> {
  const child = relative === '' ? entry.name : `${relative}/${entry.name}`;
  if (entry.isDirectory()) {
    if (!SKIPPED.has(entry.name)) await walk(root, child, depth + 1, found);
    return;
  }
  if (entry.isFile() && isTestHygienePath(child)) found.push(child);
}

async function walk(root: string, relative: string, depth: number, found: string[]): Promise<void> {
  if (depth > MAX_DEPTH) return;
  const entries = await readdir(path.join(root, relative), { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) await walkEntry(root, relative, depth, entry, found);
}

/** Every matching file under `root`, in path order, within the server's limits. */
export async function collectTestHygiene(root: string): Promise<CollectedTestHygieneFiles> {
  const found: string[] = [];
  await walk(root, '', 0, found);
  const files: CollectedTestHygieneFiles['files'] = [];
  const skipped: string[] = [];
  for (const relative of found) {
    const size = (await stat(path.join(root, relative))).size;
    if (size > MAX_TEST_HYGIENE_FILE_BYTES || files.length >= MAX_TEST_HYGIENE_FILES) {
      skipped.push(relative);
      continue;
    }
    files.push({ path: relative, text: await readFile(path.join(root, relative), 'utf8') });
  }
  return { files, skipped };
}
