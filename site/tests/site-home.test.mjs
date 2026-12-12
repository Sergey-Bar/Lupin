import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const path = (name) => new URL(`../.vitepress/theme/${name}`, import.meta.url);
const read = (name) => (existsSync(path(name)) ? readFileSync(path(name), 'utf8') : '');
const home = read('Home.vue');
const template = home.slice(home.indexOf('<template>'));
const css = read('lupin.css');
const copySource = read('home-copy.ts');
/** The English copy, loaded only once it exists, so a missing file fails a test rather than the run. */
const homeCopyModule = async () => import(path('home-copy.ts').href);
const manifest = JSON.parse(
  readFileSync(new URL('../public/shots/manifest.json', import.meta.url), 'utf8'),
);

test('the sections the nav links to exist, plus the quick start', () => {
  for (const id of ['product', 'how-it-works', 'get-started']) {
    assert.match(template, new RegExp(`id="${id}"`, 'u'), id);
  }
});

test('every image has a written description', async () => {
  // The shots are drawn by ProductShot, whose one <img> takes its alt from the copy.
  const shot = read('ProductShot.vue');
  const images = [...shot.matchAll(/<img\b[^>]*>/gsu)].map((match) => match[0]);
  assert.equal(images.length, 1);
  assert.match(images[0], /:alt="alt"/u);
  const { homeCopy } = await homeCopyModule();
  for (const scene of homeCopy().scenes) assert.ok(scene.alt.length >= 20, scene.id);
});

test('the hero shows a release decision a reader can read, not a decoration', () => {
  assert.match(template, /<StatusBand\b[^>]*aria-label="[^"]*[Ee]xample[^"]*"/su);
  // Colour is never the only carrier: the verdict is a word, and the numbers are words too.
  for (const word of ['Example ·', 'No-go', 'failing', 'flaky', 'passed', 'See what is blocking']) {
    assert.match(home, new RegExp(word, 'u'), word);
  }
  assert.match(home, /\/guide\/branch-verdict/u);
});

test('the quick start is three steps with the real commands from the guides', () => {
  assert.match(template.slice(template.indexOf('id="get-started"')), /quickStart/u);
  assert.match(home, /command: '\.\/start\.sh'/u);
  assert.match(home, /lupin test --format playwright-json/u);
  assert.match(home, /lupin gate --branch/u);
  assert.equal((home.match(/\bcommand:/gu) ?? []).length, 3);
});

test('each command has a copy button, announced through one polite live region', () => {
  assert.match(home, /navigator\.clipboard\.writeText/u);
  assert.equal((template.match(/aria-live="polite"/gu) ?? []).length, 1);
  assert.match(template, /<button\b[^>]*type="button"[^>]*:aria-label="[^"]*step\.title/su);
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

test('each section reveals once on the expressive tier, hidden only when script runs', () => {
  const homeCss = css.slice(
    css.indexOf('/* home: motion */'),
    css.indexOf('/* home: motion end */'),
  );
  const rules = [...homeCss.matchAll(/([^{}]*\[data-reveal[^{}]*)\{([^}]*)\}/gu)];
  assert.ok(rules.length >= 2, 'reveal rules exist');
  const revealed = rules.find(([, selector]) =>
    /^\s*\[data-revealed\]:not\(\[data-revealed='static'\]\)\s*$/u.test(selector),
  );
  assert.match(revealed?.[2] ?? '', /animation:\s*var\(--animate-reveal\)/u);
  for (const [, selector, body] of rules) {
    assert.doesNotMatch(body, /\d+m?s\b|cubic-bezier|linear\(/u, 'no literal timing');
    if (/:not\(\[data-revealed\]\)/u.test(selector)) {
      assert.match(selector, /\.js-reveal/u, 'the hide rule is scoped under .js-reveal');
    }
  }
  const reduced = homeCss.slice(homeCss.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /\[data-reveal\][^{]*\{[^}]*opacity:\s*1/u, 'reduced motion un-hides');
  assert.match(reduced, /\[data-reveal\][^{]*\{[^}]*animation:\s*none/u);
  // The hero already arrives with `.lupin-arrive`; it is not a reveal section.
  assert.doesNotMatch(template.slice(0, template.indexOf('id="product"')), /data-reveal/u);
  assert.equal((template.match(/\bdata-reveal\b/gu) ?? []).length, 4);
});

test('the page is minimal: at most five sections, and a lead under twenty words', async () => {
  const sections = template.match(/<section\b/gu) ?? [];
  assert.ok(sections.length <= 5, `${sections.length} sections`);
  assert.match(template, /class="lupin-lead[^"]*"[^>]*>\{\{ copy\.lead \}\}<\/p>/u);
  const { homeCopy } = await homeCopyModule();
  const words = homeCopy().lead.trim().split(/\s+/u).filter(Boolean).length;
  assert.ok(words > 0 && words < 20, `lead: ${words} words`);
});

test('no step or capability paragraph runs past one short line', () => {
  // The stages moved into the copy, so the copy is read as well as the component.
  const texts = [...`${home}\n${copySource}`.matchAll(/text: '([^']+)'/gu)];
  assert.ok(texts.length >= 3, 'the three stages are found');
  for (const [, text] of texts) {
    assert.ok(text.split(/\s+/u).length <= 12, text);
  }
});

test('the page says what Lupin is for in the AI era, and that it is free for good', async () => {
  const { homeCopy } = await homeCopyModule();
  const en = homeCopy();
  assert.match(`${en.title} ${en.titleAccent}`, /\bAI\b/u);
  assert.equal(en.closingTitle, 'Free and open source.');
  assert.ok(en.lead.split(/\s+/u).length < 20, en.lead);
  assert.match(template, /id="hero-title"[^>]*>[\s\S]*copy\.title[\s\S]*<\/h1>/u);
  assert.doesNotMatch(template, /\bpricing\b|\$\d/u);
});

test('the product section shows the three manifest scenes', async () => {
  // The home reads the manifest, so a scene added or renamed there cannot silently miss here.
  assert.match(home, /public\/shots\/manifest\.json/u);
  assert.match(template.slice(template.indexOf('id="product"')), /<ProductShot\b/u);
  const { homeCopy } = await homeCopyModule();
  assert.deepEqual(
    homeCopy().scenes.map((scene) => scene.id),
    manifest.shots.map((shot) => shot.id),
  );
  assert.doesNotMatch(home, /docs\/assets\//u);
});

test('the layout renders the Home component with the copy', () => {
  assert.match(read('Layout.vue'), /<Home :copy="homeCopy\(\)" \/>/u);
});

test('exactly one primary button per home', () => {
  assert.equal((template.match(/lupin-button primary/gu) ?? []).length, 1);
  assert.match(template, /class="lupin-closing"[\s\S]*class="lupin-button"/u);
});

test('the home arrow exists', () => {
  assert.match(template, /class="lupin-arrow"/u);
});

const rule = (selector) => {
  const at = css.lastIndexOf(`${selector} {`);
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
};

test('the status band is the app Hero: 2xl radius, elevation, a fit-content facts box, an 8px mark', () => {
  assert.match(rule('.lupin-band'), /border-radius:\s*var\(--radius-2xl\)/u);
  assert.match(rule('.lupin-band'), /box-shadow:\s*var\(--shadow-elevation-1\)/u);
  assert.match(rule('.lupin-band-facts'), /width:\s*fit-content/u);
  assert.match(rule('.lupin-band-facts'), /border-radius:\s*var\(--radius-lg\)/u);
  assert.match(rule('.lupin-band-mark'), /width:\s*8px/u);
  assert.match(rule('.lupin-band-mark'), /0 0 0 3px/u);
});

test('the footer carries no second slogan', () => {
  const footer = read('SiteFooter.vue');
  assert.doesNotMatch(footer, /Observe\. Investigate/u);
});

test('the home sections share one composition width', () => {
  assert.match(css, /--site-composition:\s*88rem/u);
  assert.match(css, /\.lupin-hero \{[^}]*padding-inline:\s*max\(/u);
  assert.match(
    css,
    /\.lupin-section,\s*\.lupin-closing\s*\{[^}]*max-width:\s*var\(--site-composition\)/su,
  );
});

test('the home carries one slogan and no unsupported claim', async () => {
  const { homeCopy } = await homeCopyModule();
  const en = homeCopy('en');
  const text = JSON.stringify(en);
  for (const gone of [
    'Forever',
    'Two minutes',
    'Honest by design',
    'Connect. Forget it',
    'fixes the obvious',
    'AI-speed',
  ]) {
    assert.ok(!text.includes(gone), gone);
  }
});

test('arrows appear only on the band action and the step links; commands carry no index', () => {
  assert.equal((template.match(/lupin-arrow/gu) ?? []).length, 2);
  const quick = template.slice(template.indexOf('class="lupin-quickstart"'));
  assert.doesNotMatch(quick.slice(0, quick.indexOf('</ol>')), /lupin-index/u);
  assert.doesNotMatch(template.slice(template.indexOf('class="lupin-closing"')), /lupin-wordmark/u);
});

test('the scenes keep DOM order: no `order`, no area swap', () => {
  const scenes = css.slice(
    css.indexOf('/* home: the product scenes'),
    css.indexOf('/* home: honest'),
  );
  assert.doesNotMatch(scenes, /(?<![-\w])order:/u);
  assert.doesNotMatch(scenes, /grid-template-areas|nth-child\(even\)/u);
});

test('a button is a capsule and a panel a rounded-2xl pane, as in the app', () => {
  // The app's Button is `rounded-full` and its Card `rounded-2xl surface-pane`; the site's
  // controls and panels read the same tokens, or the two stop looking like one product.
  // The first rule for each: later ones are the reduced-motion and forced-colours overrides.
  const first = (selector) => {
    const at = css.indexOf(`\n${selector} {`);
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
  };
  for (const selector of ['.lupin-button', '.lupin-copy']) {
    assert.match(first(selector), /border-radius:\s*var\(--radius-full\)/u, selector);
  }
  const pane = rule('.lupin-steps > li,\n.lupin-quickstart,\n.lupin-honest-panel');
  assert.match(pane, /border-radius:\s*var\(--radius-2xl\)/u);
  assert.match(pane, /box-shadow:\s*var\(--shadow-elevation-1\)/u);
});
