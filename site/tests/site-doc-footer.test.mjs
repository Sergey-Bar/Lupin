import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const footer = readFileSync(
  new URL('../.vitepress/theme/SiteDocFooter.vue', import.meta.url),
  'utf8',
);

test('the doc footer copy uses logical properties, so it mirrors in right-to-left locales', () => {
  const physical =
    /(?:margin|padding|border)-(?:left|right)\s*:|text-align\s*:\s*(?:left|right)\b|(?:^|[\s;{])(?:left|right)\s*:/mu;
  const style = footer.slice(footer.indexOf('<style'));
  assert.doesNotMatch(style, physical);
});

test('the doc footer names the VitePress version its copy tracks', () => {
  assert.match(footer, /VitePress 1\.6\.4/u);
});
