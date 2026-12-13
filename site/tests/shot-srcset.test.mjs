import assert from 'node:assert/strict';
import test from 'node:test';
import { shotSrcset } from '../.vitepress/theme/shot-srcset.ts';

test('a scene the manifest records at -sm offers both widths', () => {
  const shots = [{ id: 'verdict', sm: true }];
  assert.equal(
    shotSrcset(shots, 'verdict', 'dark', '/b/'),
    '/b/shots/verdict-dark-sm.png 1440w, /b/shots/verdict-dark.png 2880w',
  );
});

test('a scene without an sm entry offers no srcset', () => {
  assert.equal(shotSrcset([{ id: 'verdict' }], 'verdict', 'light', '/'), undefined);
  assert.equal(shotSrcset([], 'tests', 'light', '/'), undefined);
});
