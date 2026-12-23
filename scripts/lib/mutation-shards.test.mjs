import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mergeMutationReports,
  parseShardArguments,
  parseShardValue,
  shardFiles,
} from '../lib/mutation-shards.mjs';

test('parseShardArguments accepts both spellings and leaves targets alone', () => {
  assert.deepEqual(parseShardArguments(['apps/api', '--shard', '2/8', 'packages/auth']), {
    shard: { index: 2, count: 8 },
    rest: ['apps/api', 'packages/auth'],
  });
  assert.deepEqual(parseShardArguments(['--shard=8/8']), {
    shard: { index: 8, count: 8 },
    rest: [],
  });
  assert.deepEqual(parseShardArguments(['apps/api']), { shard: null, rest: ['apps/api'] });
  assert.throws(() => parseShardArguments(['--shard']), /needs a value/u);
  assert.throws(() => parseShardValue('0/8'), /between 1 and count/u);
  assert.throws(() => parseShardValue('9/8'), /between 1 and count/u);
  assert.throws(() => parseShardValue('one/eight'), /expected <index>\/<count>/u);
});

test('shardFiles is deterministic, sorted and disjoint across every shard', () => {
  const files = ['src/z.ts', 'src/a.ts', 'src/m.ts', 'src/b.ts', 'src/c.ts'];
  const shardCount = 3;
  const seen = [];
  for (let index = 1; index <= shardCount; index += 1) {
    const assigned = shardFiles(files, { index, count: shardCount });
    seen.push(...assigned);
    assert.deepEqual(assigned, shardFiles([...files].reverse(), { index, count: shardCount }));
  }
  assert.deepEqual(seen.sort(), [...files].sort());
  assert.equal(new Set(seen).size, files.length);
  assert.throws(() => shardFiles(files, { index: 0, count: 2 }), /between 1 and count/u);
  assert.throws(() => shardFiles(files, { index: 1, count: 0 }), /count must be >= 1/u);
});

test('mergeMutationReports merges disjoint file maps and refuses overlap or emptiness', () => {
  const first = {
    schemaVersion: '1.0',
    thresholds: { high: 80 },
    projectRoot: '/api',
    files: { 'src/a.ts': { mutants: [{ status: 'Killed' }] } },
  };
  const second = {
    schemaVersion: '1.0',
    thresholds: { high: 80 },
    projectRoot: '/api',
    files: { 'src/b.ts': { mutants: [{ status: 'Survived' }] } },
  };
  const merged = mergeMutationReports([first, second]);
  assert.deepEqual(Object.keys(merged.files), ['src/a.ts', 'src/b.ts']);
  assert.equal(merged.projectRoot, '/api');
  assert.throws(() => mergeMutationReports([]), /no shard/u);
  assert.throws(() => mergeMutationReports([first, first]), /overlap on src\/a\.ts/u);
  assert.throws(() => mergeMutationReports([{ files: {} }]), /holds no files/u);
  assert.throws(() => mergeMutationReports([null]), /expected a JSON object/u);
  assert.throws(() => mergeMutationReports([{ files: [] }]), /expected a files object/u);
});
