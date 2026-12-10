import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deadStateDirectories,
  missingWorktrees,
  parseBranchRefs,
  parseStashes,
  parseWorktrees,
  selectBranches,
  staleStashes,
} from './janitor.mjs';

test('a branch whose upstream is gone is read as gone', () => {
  const refs = parseBranchRefs(
    'fix-181\t[gone]\torigin/dependabot/x\nfix-195\t\torigin/fix-195\nmain\t\t\n',
  );
  assert.deepEqual(
    refs.map((ref) => [ref.name, ref.gone]),
    [
      ['fix-181', true],
      ['fix-195', false],
      ['main', false],
    ],
  );
});

test('only a merged branch that is not protected may be removed', () => {
  const refs = [
    { name: 'main', upstream: '', gone: false },
    { name: 'current', upstream: '', gone: false },
    { name: 'checked-out', upstream: '', gone: false },
    { name: 'merged', upstream: 'origin/merged', gone: false },
    { name: 'gone-merged', upstream: 'origin/gone-merged', gone: true },
    { name: 'gone-unmerged', upstream: 'origin/gone-unmerged', gone: true },
    { name: 'unmerged', upstream: 'origin/unmerged', gone: false },
  ];
  const selection = selectBranches(refs, {
    current: 'current',
    defaultBranch: 'release',
    merged: ['main', 'current', 'checked-out', 'merged', 'gone-merged'],
    checkedOut: ['checked-out'],
  });
  assert.deepEqual(
    selection.remove.map((decision) => decision.name),
    ['merged', 'gone-merged'],
  );
  const kept = new Map(selection.keep.map((decision) => [decision.name, decision.reason]));
  assert.match(kept.get('gone-unmerged') ?? '', /need a decision/);
  assert.match(kept.get('main') ?? '', /current, default, or checked out/);
  assert.match(kept.get('unmerged') ?? '', /not merged/);
});

test('a stash older than the window is stale, a newer one is not', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const seconds = Math.floor(now / 1000);
  const stashes = parseStashes(
    `stash@{0}\t${String(seconds - 5 * 86_400)}\tlocal WIP\n` +
      `stash@{1}\t${String(seconds - 60 * 86_400)}\tolder work\n`,
  );
  assert.equal(stashes.length, 2);
  const stale = staleStashes(stashes, now, 30);
  assert.deepEqual(
    stale.map((stash) => stash.ref),
    ['stash@{1}'],
  );
});

test('a worktree registration whose directory is gone is an orphan', () => {
  const worktrees = parseWorktrees(
    'worktree C:/repo\nHEAD abc\nbranch refs/heads/main\n\nworktree C:/repo/.kilo/worktrees/x\nHEAD def\nbranch refs/heads/fix\n',
  );
  assert.equal(worktrees.length, 2);
  const orphans = missingWorktrees(worktrees, (candidate) => candidate === 'C:/repo');
  assert.deepEqual(
    orphans.map((worktree) => worktree.path),
    ['C:/repo/.kilo/worktrees/x'],
  );
});

test('the dead state directories are the ones AGENTS.md names', () => {
  assert.deepEqual(
    deadStateDirectories((candidate) => candidate === '.omo'),
    ['.omo'],
  );
  assert.deepEqual(
    deadStateDirectories(() => false),
    [],
  );
});
