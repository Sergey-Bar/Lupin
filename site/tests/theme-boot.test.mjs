import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

/**
 * The inline script in `config.mts` that themes the page before the first paint. It is run here as
 * the text the browser receives, so a copy that drifted cannot pass. Its default and the values it
 * accepts must be `Layout.vue`'s, or a reader on a dark system sees light first, then dark.
 */
const config = readFileSync(new URL('../.vitepress/config.mts', import.meta.url), 'utf8');
const start = config.indexOf('`(function(){');
const script = config.slice(start + 1, config.indexOf('`', start + 1));

function boot(stored, osDark) {
  const classes = new Set();
  const attributes = {};
  const meta = { content: null, setAttribute: (_name, value) => (meta.content = value) };
  const globals = {
    document: {
      querySelector: () => meta,
      documentElement: {
        classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
        setAttribute: (name, value) => (attributes[name] = value),
      },
    },
    localStorage: { getItem: () => stored },
    matchMedia: () => ({ matches: osDark }),
  };
  new Function(...Object.keys(globals), script)(...Object.values(globals));
  return { dark: classes.has('dark'), theme: attributes['data-theme'], color: meta.content };
}

test('the boot script is found', () =>
  assert.ok(start > -1 && script.includes('lupin-site-theme')));

for (const [stored, osDark, expected] of [
  ['light', true, false],
  ['light', false, false],
  ['dark', false, true],
  ['dark', true, true],
  ['system', true, true],
  ['system', false, false],
  [null, true, true],
  [null, false, false],
  ['sepia', true, true],
  ['sepia', false, false],
]) {
  test(`stored ${String(stored)}, system ${osDark ? 'dark' : 'light'}`, () => {
    assert.deepEqual(boot(stored, osDark), {
      dark: expected,
      theme: expected ? 'dark' : 'light',
      color: expected ? '#161618' : '#fcfcfd',
    });
  });
}

test('the theme-color meta is in the head before the boot script, so the script finds it', () => {
  // The script runs where it stands. A meta written after it does not exist yet, so a dark first
  // load kept a light browser bar until hydration; the mock above cannot see that order.
  const meta = config.indexOf("name: 'theme-color'");
  assert.ok(meta > -1, 'no theme-color meta');
  assert.ok(meta < start, 'the theme-color meta comes after the boot script');
});
