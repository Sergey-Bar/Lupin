import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const read = (name) =>
  readFileSync(new URL(`../.vitepress/theme/${name}`, import.meta.url), 'utf8');
const home = read('Home.vue');
const template = home.slice(home.indexOf('<template>'));
const css = read('lupin.css');

test('the sections the nav links to exist, plus the quick start', () => {
  for (const id of ['product', 'how-it-works', 'get-started']) {
    assert.match(template, new RegExp(`id="${id}"`, 'u'), id);
  }
});

test('every image has a written description', () => {
  const images = [...template.matchAll(/<img\b[^>]*>/gsu)].map((match) => match[0]);
  assert.ok(images.length >= 1);
  for (const image of images) assert.match(image, /\balt="[^"]{20,}"/u, image);
});

test('the hero shows a release decision a reader can read, not a decoration', () => {
  assert.match(template, /class="lupin-decision\b[^"]*"[^>]*aria-label="[^"]+"/su);
  // Colour is never the only carrier: each row's verdict is a word.
  for (const word of ['Blocked', 'Failed', 'Quarantined', 'Passed', 'Not configured']) {
    assert.match(home, new RegExp(word, 'u'), word);
  }
});

test('the quick start is three steps with the real commands from the guides', () => {
  assert.match(template.slice(template.indexOf('id="get-started"')), /quickStart/u);
  assert.match(home, /command: '\.\/start\.sh'/u);
  assert.match(home, /lupin test --format playwright-json/u);
  assert.match(home, /lupin gate --branch/u);
  assert.equal((home.match(/\bcommand:/gu) ?? []).length, 3);
});

test('the showcase does not repeat the capability list', () => {
  assert.doesNotMatch(template, /lupin-showcase-notes/u);
});

test('home motion is token-timed arrival only, and stops under reduced motion', () => {
  const homeCss = css.slice(
    css.indexOf('/* home: motion */'),
    css.indexOf('/* home: motion end */'),
  );
  assert.ok(homeCss.length > 0, 'motion block is marked');
  assert.match(
    homeCss,
    /animation:\s*lupin-enter var\(--lupin-duration-150\) var\(--lupin-ease-arrive\)/u,
  );
  assert.doesNotMatch(homeCss, /\d+m?s\b(?![^(]*\))/u, 'no literal duration');
  assert.match(homeCss, /@media \(prefers-reduced-motion: reduce\)/u);
  // The nav bar is the one admitted material (site-doctor check 8); the home page has none.
  assert.doesNotMatch(homeCss, /backdrop-filter/u);
});

test('the page is minimal: at most five sections, and a lead under twenty words', () => {
  const sections = template.match(/<section\b/gu) ?? [];
  assert.ok(sections.length <= 5, `${sections.length} sections`);
  const lead = /class="lupin-lead[^"]*"[^>]*>([\s\S]*?)<\/p>/u.exec(template)?.[1] ?? '';
  const words = lead
    .replace(/<[^>]+>/gu, ' ')
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  assert.ok(words.length > 0 && words.length < 20, `${words.length} words in the lead`);
});

test('no step or capability paragraph runs past one short line', () => {
  for (const [, text] of home.matchAll(/text: '([^']+)'/gu)) {
    assert.ok(text.split(/\s+/u).length <= 12, text);
  }
});

test('the page says what Lupin is for in the AI era, and that it is free for good', () => {
  assert.match(template, /id="hero-title"[^>]*>[\s\S]*AI[\s\S]*<\/h1>/u);
  assert.match(template, /Free\. Forever\./u);
  assert.doesNotMatch(template, /\bpricing\b|\$\d/u);
});

test('the showcase shows the focus view and the insights, not a list of runs', () => {
  assert.match(home, /docs\/assets\/focus\.png/u);
  assert.match(home, /docs\/assets\/insights\.png/u);
});
