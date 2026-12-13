import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

/**
 * The site has no Tailwind, so `site/.vitepress/config.mts` reads each `@theme` block of the
 * product's token stylesheets as a `:root` rule; that is how the type scale reaches the site.
 * The rewrite understands one shape: `@theme` or `@theme inline`, holding declarations only.
 * Any other Tailwind form would be rewritten wrongly or not at all, so it fails here instead.
 * The built half (the scale is in the built CSS) is `site:doctor` check 8.
 */
const TOKENS = ['theme', 'fonts', 'motion'].map(
  (name) => new URL(`../../packages/ui/src/tokens/${name}.css`, import.meta.url),
);

/** The index just past the `}` that closes the block whose body starts at `from`. */
function blockEnd(source, from) {
  let depth = 1;
  let end = from;
  while (depth > 0 && end < source.length) {
    depth += { '{': 1, '}': -1 }[source[end]] ?? 0;
    end += 1;
  }
  return end;
}

/** What in `css` the `@theme`-as-`:root` step would get wrong, as problems. */
export function themeBlockProblems(css) {
  const source = css.replace(/\/\*[\s\S]*?\*\//gu, '');
  return [...source.matchAll(/@theme\b([^{;]*)\{/gu)].flatMap((match) => {
    const params = match[1].trim();
    const start = match.index + match[0].length;
    const body = source.slice(start, blockEnd(source, start) - 1);
    return [
      ...(params === '' || params === 'inline' ? [] : [`@theme ${params}`]),
      ...(/[@{]/u.test(body) ? [`a nested rule inside @theme ${params}`.trim()] : []),
      ...(/--[\w*-]*\s*:\s*initial\b/u.test(body) ? ['a `--…: initial` reset'] : []),
    ];
  });
}

test('the token stylesheets use only the @theme forms the site step understands', () => {
  for (const file of TOKENS) {
    assert.deepEqual(themeBlockProblems(readFileSync(file, 'utf8')), [], file.pathname);
  }
});

test('the guard can fail: it refutes each form the step does not understand', () => {
  assert.deepEqual(themeBlockProblems('@theme { --a: 1; } @theme inline { --b: 2; }'), []);
  assert.deepEqual(themeBlockProblems('@theme static { --a: 1; }'), ['@theme static']);
  assert.deepEqual(themeBlockProblems('@theme reference { --a: 1; }'), ['@theme reference']);
  assert.deepEqual(themeBlockProblems('@theme { @keyframes x { to { opacity: 1; } } }'), [
    'a nested rule inside @theme',
  ]);
  assert.deepEqual(themeBlockProblems('@theme { --color-*: initial; }'), [
    'a `--…: initial` reset',
  ]);
});
