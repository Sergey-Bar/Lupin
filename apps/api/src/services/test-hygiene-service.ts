import type { Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { readCheckedFile } from '../infrastructure/checked-file.js';
import {
  DEFAULT_IGNORED,
  isTestHygienePath,
  scanTestHygiene,
  TEST_HYGIENE_TOOL,
  type TestHygieneFile,
} from '@lupin/projects';
import { MAX_WALK_ENTRIES } from './agent-config-service.js';
import {
  MAX_TEST_HYGIENE_FILE_BYTES,
  MAX_TEST_HYGIENE_FILES,
  type HealthUploadResult,
  type TestHygieneScanResult,
} from '@lupin/shared-contracts';
import { branchFor, projectRow } from './health-findings.js';
import type { EvalOptions } from './eval-service.js';
import type { ParsedReport, UploadInput } from './repo-health-service.js';

/**
 * The built-in test-hygiene scanner: a project's test source and CI workflows, scanned by
 * `scanTestHygiene` (`@lupin/projects`) and ingested as health findings.
 *
 * **This is the product scanning a user's repository.** It is not this repository's own
 * ESLint test rules or `diff-guard`: those judge this tree and a change; this judges an
 * arbitrary repository's whole tree, which is the gap both leave.
 *
 * ## Where the files come from
 *
 * - A project with a local checkout (`repoPath`): {@link collectTestHygieneFiles} walks it,
 *   when `POST /health/scan` runs. The walk never follows a symbolic link, skips `.git` and
 *   the dependency directories, and stops at {@link MAX_TEST_HYGIENE_FILES} files of at most
 *   {@link MAX_TEST_HYGIENE_FILE_BYTES} each.
 * - A project with no checkout here (git-sourced, CI-only): its CI sends the files to
 *   `POST /health/test-hygiene`.
 *
 * ## Inconclusive is not clean
 *
 * A walk that stopped at a limit sets `truncated`, and the report is ingested with
 * `complete: false`. A finding the truncated scan did not mention is therefore **not**
 * marked fixed: an unread file is not a clean one.
 */
export interface TestHygieneOptions extends EvalOptions {
  /** The health ingestion with its hooks, so findings grade and alert as any scanner's. */
  ingestParsed: (
    input: Omit<UploadInput, 'bytes'>,
    parsed: ParsedReport,
  ) => Promise<HealthUploadResult>;
}

const MAX_DEPTH = 16;
/** Directories never walked. `.git` is the largest and holds no test source. */
const SKIPPED = new Set(['.git', ...DEFAULT_IGNORED]);

interface Walk {
  root: string;
  files: TestHygieneFile[];
  unreadable: string[];
  visited: number;
  ignored: number;
  truncated: boolean;
}

async function readCandidate(walk: Walk, full: string, relative: string): Promise<void> {
  const stats = await lstat(full);
  if (!stats.isFile() || stats.size > MAX_TEST_HYGIENE_FILE_BYTES) {
    walk.ignored += 1;
    walk.unreadable.push(relative);
    walk.truncated = true;
    return;
  }
  // Through the handle that checked it again: a name swapped for a link since `lstat`, or a
  // file grown past the limit, is ignored rather than read.
  const bytes = await readCheckedFile(full, stats, MAX_TEST_HYGIENE_FILE_BYTES);
  if (bytes === null) {
    walk.ignored += 1;
    walk.unreadable.push(relative);
    walk.truncated = true;
    return;
  }
  walk.files.push({ path: relative, text: bytes.toString('utf8') });
}

async function walkDirectory(walk: Walk, directory: string, depth: number): Promise<void> {
  if (depth > MAX_DEPTH) return;
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (walk.visited >= MAX_WALK_ENTRIES || walk.files.length >= MAX_TEST_HYGIENE_FILES) {
      walk.truncated = true;
      return;
    }
    walk.visited += 1;
    await visitEntry(walk, path.join(directory, entry.name), entry, depth);
  }
}

async function visitEntry(walk: Walk, full: string, entry: Dirent, depth: number): Promise<void> {
  // A symbolic link is never followed, to a file or a directory: it can point outside.
  if (entry.isSymbolicLink()) return;
  if (entry.isDirectory()) {
    if (!SKIPPED.has(entry.name)) await walkDirectory(walk, full, depth + 1);
    return;
  }
  const relative = path.relative(walk.root, full).split(path.sep).join('/');
  if (entry.isFile() && isTestHygienePath(relative)) await readCandidate(walk, full, relative);
}

/** The test and CI files of a local checkout, bounded, never following a link. */
export async function collectTestHygieneFiles(root: string): Promise<{
  files: TestHygieneFile[];
  ignored: number;
  truncated: boolean;
  unreadable: string[];
}> {
  const walk: Walk = {
    root: path.resolve(root),
    files: [],
    unreadable: [],
    visited: 0,
    ignored: 0,
    truncated: false,
  };
  await walkDirectory(walk, walk.root, 0);
  return {
    files: walk.files,
    ignored: walk.ignored,
    truncated: walk.truncated,
    unreadable: walk.unreadable,
  };
}

/** A sent path, repository-relative with forward slashes, or `null` if it climbs out. */
function relativePath(raw: string): string | null {
  const normalised = path.posix.normalize(raw.replace(/\\/gu, '/')).replace(/^\.\//u, '');
  if (normalised.startsWith('../') || normalised === '..' || path.posix.isAbsolute(normalised)) {
    return null;
  }
  return normalised;
}

/** Files a caller sent, kept only when they are test or CI source inside the repository. */
function admissible(files: readonly TestHygieneFile[]): {
  files: TestHygieneFile[];
  ignored: number;
  truncated: boolean;
  unreadable: string[];
} {
  const kept: TestHygieneFile[] = [];
  const unreadable: string[] = [];
  let ignored = files.length - Math.min(files.length, MAX_TEST_HYGIENE_FILES);
  let truncated = files.length > MAX_TEST_HYGIENE_FILES;
  for (const file of files.slice(0, MAX_TEST_HYGIENE_FILES)) {
    const relative = relativePath(file.path);
    if (relative === null || !isTestHygienePath(relative)) {
      ignored += 1;
      continue;
    }
    if (Buffer.byteLength(file.text, 'utf8') > MAX_TEST_HYGIENE_FILE_BYTES) {
      ignored += 1;
      unreadable.push(relative);
      truncated = true;
      continue;
    }
    kept.push({ path: relative, text: file.text });
  }
  return { files: kept, ignored, truncated, unreadable };
}

export interface TestHygieneInput {
  branch?: string | undefined;
  commit?: string | undefined;
  files: readonly TestHygieneFile[];
  /** A local walk already stopped at a limit, before the files reached this function. */
  truncated?: boolean;
  /** Paths the walk matched but could not read. */
  unreadable?: readonly string[];
  heuristics?: boolean;
  source: 'ci' | 'runner' | 'manual';
}

/** Scans the files and ingests the findings under the test-effectiveness dimension. */
export async function ingestTestHygiene(
  options: TestHygieneOptions,
  projectId: string,
  input: TestHygieneInput,
): Promise<TestHygieneScanResult> {
  const project = await projectRow(options, projectId);
  const branch = branchFor(project, input.branch);
  const admitted = admissible(input.files);
  const unreadable = [...(input.unreadable ?? []), ...admitted.unreadable];
  const scan = scanTestHygiene(admitted.files, {
    includeHeuristics: input.heuristics === true,
    unreadable,
  });
  const truncated = input.truncated === true || admitted.truncated || scan.truncated;
  const result = await options.ingestParsed(
    {
      projectId: project.id,
      format: 'lupin-test-hygiene',
      branch,
      commitSha: input.commit,
      source: input.source,
    },
    {
      tools: [
        { tool: { name: TEST_HYGIENE_TOOL, version: null }, dimensions: ['test-effectiveness'] },
      ],
      findings: scan.findings,
      metrics: [],
      complete: !truncated,
    },
  );
  return {
    branch: result.branch,
    filesScanned: scan.filesScanned,
    ignored: admitted.ignored,
    truncated,
    findings: result.findings,
    heuristics: scan.heuristics,
  };
}

/**
 * The built-in scan of a local checkout, for `POST /health/scan`. `null` when the project has
 * no checkout here — the scan route then reports only what it can run.
 */
export async function scanLocalTestHygiene(
  options: TestHygieneOptions,
  projectId: string,
): Promise<string | null> {
  const project = await projectRow(options, projectId);
  if (project.repoPath === null) return null;
  const collected = await collectTestHygieneFiles(project.repoPath);
  await ingestTestHygiene(options, project.id, {
    files: collected.files,
    truncated: collected.truncated,
    unreadable: collected.unreadable,
    source: 'runner',
  });
  return TEST_HYGIENE_TOOL;
}
