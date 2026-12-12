import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { URL, fileURLToPath } from 'node:url';
import test from 'node:test';

const site = fileURLToPath(new URL('../../site/', import.meta.url));
const read = (relative) => readFileSync(`${site}${relative}`, 'utf8');
const config = read('.vitepress/config.mts');

test('a shared link carries a title, a description and a preview image', () => {
  for (const property of ['og:title', 'og:description', 'og:image', 'og:type']) {
    assert.match(config, new RegExp(`property: '${property}'`), property);
  }
  assert.match(config, /name: 'twitter:card', content: 'summary_large_image'/);
});

test('the preview image exists and is resolved against the deploy base', () => {
  assert.ok(existsSync(`${site}public/og-image.png`), 'site/public/og-image.png');
  // A project page lives under /<repo>/, and a crawler does not resolve a relative URL.
  assert.match(config, /og-image\.png/);
  assert.match(config, /SITE_URL/);
  // The alt describes the card as drawn: the example verdict, not an older line.
  assert.match(config, /property: 'og:image:alt',\s*content:\s*'[^']*No-go[^']*'/);
});

test('the nav draws the wordmark the product draws: the name, then a full stop in the accent', () => {
  const layout = read('.vitepress/theme/Layout.vue');
  assert.match(layout, /#nav-bar-title-after/);
  assert.match(layout, /class="lupin-wordmark-dot"/);
  const css = read('.vitepress/theme/lupin.css');
  assert.match(css, /\.lupin-wordmark-dot\s*\{[^}]*color:\s*var\(--site-accent\)/s);
});

test('the nav title is set once, in sentence case at the brand tracking', () => {
  const custom = read('.vitepress/theme/custom.css');
  assert.doesNotMatch(custom, /\.VPNavBarTitle \.title/, 'custom.css must not restyle the title');
  const css = read('.vitepress/theme/lupin.css');
  assert.match(css, /\.VPNavBarTitle \.title\s*\{[^}]*letter-spacing:\s*-0\.02em/s);
  assert.doesNotMatch(css, /\.VPNavBarTitle \.title\s*\{[^}]*uppercase/s);
});

test('the site theme defaults to the system preference', () => {
  const layout = read('.vitepress/theme/Layout.vue');
  assert.match(layout, /ref<SiteTheme>\('system'\)/);
  assert.match(
    layout,
    /apply\(saved === 'light' \|\| saved === 'dark' \|\| saved === 'system' \? saved : 'system', false\)/,
  );
  // A cleared preference (another tab removed the key) falls back the same way.
  assert.match(layout, /event\.newValue === null\) \{\s*apply\('system', false\)/);
});

test('headings use the display face', () => {
  const lupin = read('.vitepress/theme/lupin.css');
  const custom = read('.vitepress/theme/custom.css');
  assert.match(lupin, /\.lupin-hero h1\s*\{[^}]*var\(--lupin-font-display\)/s);
  assert.match(
    lupin,
    /\.lupin-section h2,\s*\.lupin-closing h2\s*\{[^}]*var\(--lupin-font-display\)/s,
  );
  assert.match(custom, /\.vp-doc h1\s*\{[^}]*var\(--lupin-font-display\)/s);
});

test('heading sizes are ladder tokens at both ends of the clamp', () => {
  const sizes = [
    ...read('.vitepress/theme/lupin.css').matchAll(
      /(?:\.lupin-hero h1|\.lupin-closing h2)\s*\{[^}]*?font-size:([^;]+);/gs,
    ),
    ...read('.vitepress/theme/custom.css').matchAll(/\.vp-doc h1\s*\{[^}]*?font-size:([^;]+);/gs),
  ].map((m) => m[1]);
  assert.ok(sizes.length >= 3, 'hero, section and doc h1 sizes found');
  for (const size of sizes) {
    assert.match(size, /var\(--text-/, size);
    assert.doesNotMatch(size, /\d(px|rem)\b/, size);
  }
});

test('the site display steps continue the 1.2 ladder from the top token', () => {
  const css = read('.vitepress/theme/lupin.css');
  const steps = [...css.matchAll(/--site-text-(\w+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(steps, [
    ['6xl', 'calc(var(--text-5xl) * 1.2)'],
    ['7xl', 'calc(var(--text-5xl) * 1.44)'],
    ['8xl', 'calc(var(--text-5xl) * 1.728)'],
  ]);
  assert.match(
    css,
    /\.lupin-hero h1\s*\{\s*font-size:\s*clamp\(var\(--text-4xl\), 6vw, var\(--site-text-8xl\)\)/,
  );
  assert.match(css, /font-size:\s*clamp\(var\(--text-3xl\), 4vw, var\(--site-text-6xl\)\)/);
});

test('no uppercase transform in the site theme', () => {
  const dir = `${site}.vitepress/theme/`;
  for (const file of readdirSync(dir).filter((f) => /\.(css|vue)$/.test(f))) {
    assert.doesNotMatch(readFileSync(`${dir}${file}`, 'utf8'), /text-transform:\s*uppercase/, file);
  }
});

test('the journey title is skipped when it repeats the page title', () => {
  const journey = read('.vitepress/theme/PageJourney.vue');
  assert.match(journey, /useData\(\)/);
  assert.match(journey, /<strong v-if="showTitle"/);
  assert.match(journey, /showTitle\s*=\s*computed\([^]*norm\([^)]*goal\)\s*!==\s*norm\(/);
});
