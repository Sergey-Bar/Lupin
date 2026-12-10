import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import {
  deadStateDirectories,
  missingWorktrees,
  parseBranchRefs,
  parseStashes,
  parseWorktrees,
  selectBranches,
  staleStashes,
} from './lib/janitor.mjs';

/**
 * `pnpm janitor` - report stale branches, stashes and worktrees; remove only with `--apply`.
 *
 * The default is report-only on purpose. Deleting a branch, a stash or a worktree is the one
 * class of housekeeping that cannot be undone from the tree, so the command that finds the
 * work never does it by default. `--apply` is the explicit consent, and even then the rules
 * in `scripts/lib/janitor.mjs` protect the current branch, the default branch, `main`,
 * `master`, every branch checked out in a worktree, and every branch that is not merged.
 *
 *   --apply        remove what the report names
 *   --days <n>     stashes older than n days (default 30; minimum 1)
 *
 * Exit codes: 0 when the report ran (with or without removals), 1 when `--apply` failed on
 * something, 2 for a bad argument.
 */

/** @param {string} flag @returns {string | undefined} */
function flagValue(flag) {
  const at = process.argv.indexOf(flag);
  return at === -1 ? undefined : process.argv[at + 1];
}

/**
 * @param {string[]} args
 * @param {string} cwd
 * @returns {string}
 */
function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const apply = process.argv.includes('--apply');
const daysFlag = flagValue('--days');
const days = daysFlag === undefined ? 30 : Number(daysFlag);
if (!Number.isInteger(days) || days < 1) {
  console.error('janitor: --days must be a whole number of days, at least 1');
  process.exit(2);
}

const root = git(['rev-parse', '--show-toplevel'], process.cwd()).trim();
const current = git(['rev-parse', '--abbrev-ref', 'HEAD'], root).trim();
/** @returns {string} */
function defaultBranch() {
  try {
    const symbolic = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], root).trim();
    const name = symbolic.replace(/^origin\//, '');
    if (name !== '') return name;
  } catch {
    // No origin/HEAD: fall through to the local names.
  }
  try {
    git(['show-ref', '--verify', '--quiet', 'refs/heads/main'], root);
    return 'main';
  } catch {
    return current;
  }
}
const base = defaultBranch();

const refs = parseBranchRefs(
  git(
    [
      'for-each-ref',
      '--format=%(refname:short)\t%(upstream:track)\t%(upstream:short)',
      'refs/heads',
    ],
    root,
  ),
);
const merged = git(['branch', '--merged', base, '--format=%(refname:short)'], root)
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line !== '');
const worktrees = parseWorktrees(git(['worktree', 'list', '--porcelain'], root));
const checkedOut = worktrees
  .map((worktree) => worktree.branch?.replace(/^refs\/heads\//, '') ?? '')
  .filter((name) => name !== '');
const branches = selectBranches(refs, {
  current,
  defaultBranch: base,
  merged,
  checkedOut,
});

const now = Date.now();
const stashes = staleStashes(
  parseStashes(git(['stash', 'list', '--format=%gd%x09%ct%x09%gs'], root)),
  now,
  days,
);
const orphans = missingWorktrees(worktrees, (candidate) => existsSync(candidate));
const dead = deadStateDirectories((candidate) => existsSync(path.join(root, candidate)));

const report = [];
report.push(`Janitor for ${path.basename(root)} (default branch: ${base}, current: ${current})`);
if (!apply) {
  report.push('Report only. Pass --apply to remove what is listed.');
}
report.push('');
report.push(`Branches to remove (${String(branches.remove.length)}):`);
for (const branch of branches.remove) report.push(`  - ${branch.name} (${branch.reason})`);
if (branches.remove.length === 0) report.push('  none');

report.push('');
report.push(`Branches kept (${String(branches.keep.length)}):`);
for (const branch of branches.keep) report.push(`  - ${branch.name} (${branch.reason})`);
if (branches.keep.length === 0) report.push('  none');

report.push('');
report.push(`Stashes older than ${String(days)} day(s) (${String(stashes.length)}):`);
for (const stash of stashes) {
  const age = Math.floor((now - stash.at) / 86_400_000);
  report.push(`  - ${stash.ref} (${String(age)} days old): ${stash.subject}`);
}
if (stashes.length === 0) report.push('  none');

report.push('');
report.push(`Worktree registrations whose directory is gone (${String(orphans.length)}):`);
for (const worktree of orphans) report.push(`  - ${worktree.path}`);
if (orphans.length === 0) report.push('  none');

report.push('');
report.push(`Dead state directories (${String(dead.length)}):`);
for (const directory of dead) report.push(`  - ${directory}`);
if (dead.length === 0) report.push('  none');

/** @type {string[]} */
const failures = [];
if (apply) {
  report.push('');
  report.push('Applying:');
  for (const branch of branches.remove) {
    try {
      git(['branch', '-D', branch.name], root);
      report.push(`  removed branch ${branch.name}`);
    } catch (failure) {
      failures.push(
        `branch ${branch.name}: ${failure instanceof Error ? failure.message : String(failure)}`,
      );
    }
  }
  for (const stash of stashes) {
    try {
      git(['stash', 'drop', stash.ref], root);
      report.push(`  dropped ${stash.ref}`);
    } catch (failure) {
      failures.push(
        `${stash.ref}: ${failure instanceof Error ? failure.message : String(failure)}`,
      );
    }
  }
  if (orphans.length > 0) {
    try {
      git(['worktree', 'prune'], root);
      report.push('  pruned orphan worktree registrations');
    } catch (failure) {
      failures.push(
        `worktree prune: ${failure instanceof Error ? failure.message : String(failure)}`,
      );
    }
  }
  for (const directory of dead) {
    try {
      rmSync(path.join(root, directory), { recursive: true, force: true });
      report.push(`  removed ${directory}`);
    } catch (failure) {
      failures.push(
        `${directory}: ${failure instanceof Error ? failure.message : String(failure)}`,
      );
    }
  }
  if (failures.length === 0 && branches.remove.length + stashes.length + dead.length === 0) {
    report.push('  nothing to do');
  }
}

console.log(report.join('\n'));
if (failures.length > 0) {
  console.error('');
  console.error('janitor: some removals failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
