/**
 * The janitor's decisions, as pure functions.
 *
 * `scripts/janitor.mjs` is the thin shell around this module: it asks git for the branches,
 * stashes and worktrees, prints the plan, and removes only when `--apply` is passed. Keeping
 * the selection here means the rule "never delete the current branch, the default branch or
 * a branch checked out in a worktree" is a tested table instead of a sentence in a shell
 * script that nobody reads.
 *
 * @typedef {object} BranchRef
 * @property {string} name
 * @property {string} upstream
 * @property {boolean} gone
 *
 * @typedef {object} Decision
 * @property {string} name
 * @property {string} reason
 */

/**
 * `git for-each-ref --format=%(refname:short)\t%(upstream:track)\t%(upstream:short)` rows.
 *
 * @param {string} text
 * @returns {BranchRef[]}
 */
export function parseBranchRefs(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [name = '', track = '', upstream = ''] = line.split('\t');
      return { name: name.trim(), upstream: upstream.trim(), gone: /\[gone\]/.test(track) };
    })
    .filter((ref) => ref.name !== '');
}

/**
 * Which local branches may be removed, and why the rest are kept.
 *
 * A branch is removable only when it is merged into the default branch **and** is not the
 * current branch, the default branch, or checked out somewhere. A branch whose upstream is
 * gone but which was never merged is reported and kept: its commits exist nowhere else, and
 * deleting it is the one thing a janitor must not do by guessing.
 *
 * @param {BranchRef[]} refs
 * @param {{ current: string, defaultBranch: string, merged: string[], checkedOut: string[] }} options
 * @returns {{ remove: Decision[], keep: Decision[] }}
 */
export function selectBranches(refs, options) {
  const protectedNames = new Set([
    options.current,
    options.defaultBranch,
    // The two conventional default names are protected even when the configured default is
    // something else. A branch called `main` is never a janitor's to delete.
    'main',
    'master',
    ...options.checkedOut,
  ]);
  const merged = new Set(options.merged);
  /** @type {Decision[]} */
  const remove = [];
  /** @type {Decision[]} */
  const keep = [];
  for (const ref of refs) {
    if (protectedNames.has(ref.name)) {
      keep.push({ name: ref.name, reason: 'current, default, or checked out in a worktree' });
      continue;
    }
    if (!merged.has(ref.name)) {
      keep.push({
        name: ref.name,
        reason: ref.gone
          ? 'upstream is gone but the branch is not merged; its commits need a decision'
          : 'not merged into the default branch',
      });
      continue;
    }
    remove.push({
      name: ref.name,
      reason: ref.gone ? 'upstream is gone and the branch is merged' : 'merged',
    });
  }
  return { remove, keep };
}

/**
 * `git stash list --format=%gd%x09%ct%x09%gs` rows.
 *
 * @param {string} text
 * @returns {Array<{ ref: string, at: number, subject: string }>}
 */
export function parseStashes(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [ref = '', at = '', ...subject] = line.split('\t');
      return { ref: ref.trim(), at: Number(at) * 1000, subject: subject.join('\t') };
    })
    .filter((stash) => stash.ref !== '' && Number.isFinite(stash.at));
}

/**
 * Stashes older than `days`.
 *
 * @param {Array<{ ref: string, at: number, subject: string }>} stashes
 * @param {number} now milliseconds
 * @param {number} days
 * @returns {Array<{ ref: string, at: number, subject: string }>}
 */
export function staleStashes(stashes, now, days) {
  const cutoff = now - days * 86_400_000;
  return stashes.filter((stash) => stash.at < cutoff);
}

/**
 * `git worktree list --porcelain` blocks.
 *
 * @param {string} text
 * @returns {Array<{ path: string, branch: string | null }>}
 */
export function parseWorktrees(text) {
  /** @type {Array<{ path: string, branch: string | null }>} */
  const worktrees = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const pathLine = lines.find((line) => line.startsWith('worktree '));
    if (pathLine === undefined) continue;
    const branchLine = lines.find((line) => line.startsWith('branch '));
    worktrees.push({
      path: pathLine.slice('worktree '.length).trim(),
      branch: branchLine === undefined ? null : branchLine.slice('branch '.length).trim(),
    });
  }
  return worktrees;
}

/**
 * Worktree registrations whose directory no longer exists.
 *
 * @param {Array<{ path: string, branch: string | null }>} worktrees
 * @param {(path: string) => boolean} exists
 * @returns {Array<{ path: string, branch: string | null }>}
 */
export function missingWorktrees(worktrees, exists) {
  return worktrees.filter((worktree) => !exists(worktree.path));
}

/**
 * Dead state directories a person would otherwise keep meeting in the tree.
 *
 * @param {(path: string) => boolean} exists
 * @returns {string[]}
 */
export function deadStateDirectories(exists) {
  return ['.omo', '.sisyphus'].filter((path) => exists(path));
}
