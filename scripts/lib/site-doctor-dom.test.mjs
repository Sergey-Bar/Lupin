import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * `site-doctor`'s checks 8 and 9, against a real built site.
 *
 * **This test exists because check 9 had never run.** Its DOM half needs
 * `SITE_DOCTOR_BUILT=1`, which is unset in CI and on a fresh checkout, and the reason
 * that is recorded — `pr-reporting` is the honest tier *while the site is not
 * deployed* — had quietly become "this half has never executed". The first run against
 * a build reported all nine pages as having no `lang`, because `hasLangAttribute`
 * anchored its `<html` search to the first token of the file and every page VitePress
 * emits starts with `<!DOCTYPE html>`.
 *
 * **The test builds the site itself.** `verify` runs `test:integration` *before*
 * `build`, so a test that assumed `site/dist` existed would fail on every checkout and
 * would be deleted. `vitepress build` takes about three seconds here and this suite
 * runs serially with nothing competing, which is exactly the reasoning
 * `scripts/lib/contract-double-assertion.test.mjs` records for the same trade.
 *
 * What is asserted is both directions, because the failure mode of "found nothing" is
 * a `GAP` that reads like a pass: the pages must be counted, every DOM check must have
 * run, and check 8's token half must be proven to still be able to fail.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const doctor = path.join(root, 'scripts', 'site-doctor.mjs');
const sitePackage = path.join(root, 'site');
const siteTheme = path.join(sitePackage, '.vitepress', 'theme', 'custom.css');

/** Build the site, so the DOM half has something to read. */
function buildSite() {
  execFileSync('npx', ['--no-install', 'vitepress', 'build', '.'], {
    cwd: sitePackage,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    maxBuffer: 32 * 1024 * 1024,
  });
}

/** @param {string} [extra] */
function runDoctor(extra = '') {
  try {
    return execFileSync(process.execPath, [doctor], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SITE_DOCTOR_BUILT: '1', ...(extra ? { X: extra } : {}) },
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (failure) {
    const result = /** @type {{ stdout: string }} */ (/** @type {unknown} */ (failure));
    return `${result.stdout ?? ''}`;
  }
}

buildSite();
const built = runDoctor();

test('every DOM check runs when the site is built, rather than reporting GAP', () => {
  assert.doesNotMatch(
    built,
    /^\s*GAP\s+\d\./m,
    `a DOM check reported GAP despite a build:\n${built}`,
  );
  assert.doesNotMatch(built, /^\s*fail\s+\d\./m, `site-doctor failed with a build:\n${built}`);
});

test('the built pages are counted, so the checks measured something', () => {
  // Nine pages is what this site publishes today. A number here is the difference
  // between "checks 7 to 9 ran" and "they found no problems in nothing" — which is
  // the shape a check has when its input is missing and it says `pass`.
  const rendered = /(\d+) page\(s\) rendered/.exec(built);
  assert.ok(rendered !== null, `no page count in the output:\n${built}`);
  assert.ok(Number(rendered[1] ?? '0') > 0, 'site-doctor rendered zero pages');
});

test('check 9 accepts a page whose <html> follows a doctype', () => {
  // The regression, stated directly so the shape is in the suite rather than only in
  // a commit message. `hasLangAttribute` anchored `^<html` at the first token, and
  // every file VitePress emits opens with `<!DOCTYPE html>`.
  assert.doesNotMatch(built, /has no lang on <html>/, 'a built page was reported without a lang');
});

test('check 8 reports both halves in its name, so a dropped half is visible', () => {
  assert.match(
    built,
    /pass\s+8\.\s+the site uses the product palette, and every image has alt text/,
  );
});

test('the token half of check 8 still fails on a site that ships its own palette', () => {
  // **The direction that matters, proved by breaking it.** A stylesheet that stops
  // importing `theme.css` and writes its own hex values is the drift this check
  // exists to catch, and it is visible from the source — so it has to fail.
  //
  // The real file is mutated and restored, rather than a fixture tree being copied:
  // `site-doctor` resolves `ROOT` from its own location, so a copy of the repository
  // would mean a second copy of every check, and a check that only exists in a test's
  // fixture is not the one that runs in the gate.
  const original = readFileSync(siteTheme, 'utf8');
  try {
    writeFileSync(
      siteTheme,
      original.replace(
        /@import '[^']*tokens\/(?:theme|fonts)\.css';\n/g,
        ':root {\n  --vp-c-bg: #0b0b0c;\n}\n',
      ),
      'utf8',
    );
    const output = runDoctor();
    assert.match(
      output,
      /imports no token stylesheet|does not import `theme\.css`/,
      'a site that stopped importing the product tokens still passed check 8',
    );
  } finally {
    writeFileSync(siteTheme, original, 'utf8');
  }
  // And the restore is itself asserted: a test that leaves the tree broken has moved
  // the defect rather than caught it.
  assert.equal(readFileSync(siteTheme, 'utf8'), original, 'custom.css was not restored');
});

test('check 8 catches a literal colour in the site stylesheet', () => {
  // A hex next to a token is the same drift one file later: the token set is right
  // and one surface has quietly stopped using it. `Canvas` and `CanvasText` are the
  // exception and are named in the check, because inside `forced-colors` they *are*
  // the user's palette by name.
  const original = readFileSync(siteTheme, 'utf8');
  try {
    writeFileSync(siteTheme, `${original}\n.rogue { color: #ff0000; }\n`, 'utf8');
    assert.match(runDoctor(), /has a literal colour/, 'a literal hex in the site passed check 8');
  } finally {
    writeFileSync(siteTheme, original, 'utf8');
  }
  assert.equal(readFileSync(siteTheme, 'utf8'), original);
});

test('check 8 reads every theme stylesheet, not only custom.css', () => {
  // `lupin.css` re-pointed the product tokens at a hex palette from a sibling file and
  // check 8 stayed green, because it read one file. A palette in any other stylesheet
  // must fail, and so must `lupin.css` itself — there is no exception, since the palette moved into the product tokens.
  const rogue = path.join(sitePackage, '.vitepress', 'theme', 'rogue-palette.css');
  try {
    writeFileSync(rogue, ':root {\n  --lupin-accent: #ff0000;\n}\n', 'utf8');
    assert.match(
      runDoctor(),
      /rogue-palette\.css:2` has a literal colour/,
      'a hex palette in a second theme stylesheet passed check 8',
    );
  } finally {
    rmSync(rogue, { force: true });
  }
});

test('check 8 reads every stylesheet in the site theme, not only custom.css', () => {
  // **The hole this closes.** Check 8 read one file, and the site's identity lived in a
  // second one: `lupin.css` declared sixteen literal colours and overrode the product's
  // palette, and the check passed throughout because it never opened the file. A copied
  // palette is as likely to be written in OKLCH as in hex now that the product's is, so
  // both are planted.
  const lupinTheme = path.join(sitePackage, '.vitepress', 'theme', 'lupin.css');
  const original = readFileSync(lupinTheme, 'utf8');
  for (const rogue of ['.rogue { color: #6754ae; }', '.rogue { color: oklch(50% 0.13 290); }']) {
    try {
      writeFileSync(lupinTheme, `${original}\n${rogue}\n`, 'utf8');
      assert.match(
        runDoctor(),
        /lupin\.css:\d+` has a literal colour/,
        `a literal colour in lupin.css passed check 8: ${rogue}`,
      );
    } finally {
      writeFileSync(lupinTheme, original, 'utf8');
    }
  }
  assert.equal(readFileSync(lupinTheme, 'utf8'), original, 'lupin.css was not restored');
});

test('check 8 catches a literal duration or easing in a site component style', () => {
  // The site imports `motion.css`, so a `300ms` or a bare `ease` in a component is a second
  // motion policy the reduced-motion scale cannot reach. Six components carried one.
  const component = path.join(sitePackage, '.vitepress', 'theme', 'PageJourney.vue');
  const original = readFileSync(component, 'utf8');
  for (const rogue of [
    '.rogue { animation: x 300ms ease; }',
    '.rogue { transition: opacity 0.4s; }',
  ]) {
    try {
      writeFileSync(component, original.replace('</style>', `${rogue}\n</style>`), 'utf8');
      assert.match(
        runDoctor(),
        /PageJourney\.vue:\d+` has a literal duration or easing/,
        `a literal motion value in a component style passed check 8: ${rogue}`,
      );
    } finally {
      writeFileSync(component, original, 'utf8');
    }
  }
  assert.equal(readFileSync(component, 'utf8'), original, 'PageJourney.vue was not restored');
});

test('check 8 does not read a component template or script as motion', () => {
  // `steps: [` and "the next three steps" are prose and data, not easings.
  assert.doesNotMatch(built, /has a literal duration or easing/);
});

/**
 * Check 8's filter rule: the nav bar is the one site surface admitted to the translucent
 * material, so a `backdrop-filter` is legal only under `.VPNavBar`, inside `@supports`,
 * blurred by the product's token.
 *
 * @param {string} rogue CSS appended to `lupin.css` for one doctor run
 */
function doctorWithLupinCss(rogue) {
  const lupinTheme = path.join(sitePackage, '.vitepress', 'theme', 'lupin.css');
  const original = readFileSync(lupinTheme, 'utf8');
  try {
    writeFileSync(lupinTheme, `${original}\n${rogue}\n`, 'utf8');
    return runDoctor();
  } finally {
    writeFileSync(lupinTheme, original, 'utf8');
  }
}

/** A filter block as CSS; the property name is assembled so the lint rule on the class is not tripped by a fixture. */
const filterRule = (
  /** @type {string} */ selector,
  /** @type {string} */ value,
  supports = true,
) => {
  const rule = `${selector} {\n  ${['backdrop', 'filter'].join('-')}: ${value};\n}`;
  return supports
    ? `@supports (${['backdrop', 'filter'].join('-')}: blur(1px)) {\n${rule}\n}`
    : rule;
};

test('the translucent filter outside .VPNavBar fails check 8', () => {
  const output = doctorWithLupinCss(
    filterRule('.lupin-hero', 'blur(var(--lupin-translucent-blur))'),
  );
  assert.match(output, /lupin\.css.*\.lupin-hero.*only \.VPNavBar is admitted/s);
});

test('a literal blur radius fails check 8', () => {
  const output = doctorWithLupinCss(filterRule('.VPNavBar', 'blur(20px)'));
  assert.match(output, /lupin\.css.*\.VPNavBar.*--lupin-translucent-blur/s);
});

test('the translucent filter outside @supports fails check 8', () => {
  const output = doctorWithLupinCss(
    filterRule('.VPNavBar', 'blur(var(--lupin-translucent-blur))', false),
  );
  assert.match(output, /lupin\.css.*\.VPNavBar.*has a backdrop-filter outside an @supports block/s);
});

test('the property name is matched without regard to case', () => {
  const output = doctorWithLupinCss(
    filterRule('.lupin-hero', 'blur(20px)').replace(/backdrop-filter:/g, 'BACKDROP-FILTER:'),
  );
  assert.match(output, /lupin\.css.*\.lupin-hero.*only \.VPNavBar is admitted/s);
});

test('a literal blur beside the token still fails check 8', () => {
  const output = doctorWithLupinCss(
    filterRule('.VPNavBar', 'blur(20px) blur(var(--lupin-translucent-blur))'),
  );
  assert.match(output, /lupin\.css.*\.VPNavBar.*is not blur\(var\(--lupin-translucent-blur\)\)/s);
});

test('a filter nested under another selector fails check 8', () => {
  const output = doctorWithLupinCss(
    `.lupin-hero {\n${filterRule('.VPNavBar', 'blur(var(--lupin-translucent-blur))')}\n}`,
  );
  assert.match(output, /lupin\.css.*\.VPNavBar.*only \.VPNavBar is admitted/s);
});

test('a filter in a theme component <style> block fails check 8', () => {
  const component = path.join(sitePackage, '.vitepress', 'theme', 'PageJourney.vue');
  const original = readFileSync(component, 'utf8');
  const rogue = filterRule('.rogue', 'blur(var(--lupin-translucent-blur))');
  try {
    writeFileSync(component, original.replace('</style>', `${rogue}\n</style>`), 'utf8');
    assert.match(runDoctor(), /PageJourney\.vue` `\.rogue` has a backdrop-filter; only/);
  } finally {
    writeFileSync(component, original, 'utf8');
  }
  assert.equal(readFileSync(component, 'utf8'), original, 'PageJourney.vue was not restored');
});

test('the real site stylesheets pass check 8, nav bar material included', () => {
  assert.match(built, /pass\s+8\./);
  assert.match(
    readFileSync(path.join(sitePackage, '.vitepress', 'theme', 'lupin.css'), 'utf8'),
    /\.VPNavBar \{[^}]*blur\(var\(--lupin-translucent-blur\)\)/,
  );
});

test('check 8 catches a physical direction in a site stylesheet or component style', () => {
  // The site is written start/end so a right-to-left page mirrors. Each rogue is a different
  // property family: margin, inset, border side, radius corner, text-align.
  const component = path.join(sitePackage, '.vitepress', 'theme', 'PageJourney.vue');
  const original = readFileSync(component, 'utf8');
  for (const rogue of [
    'margin-left: 1rem',
    'inset: 0; right: 0',
    'border-right: 1px solid var(--lupin-border)',
    'border-top-left-radius: var(--radius-md)',
    'text-align: left',
  ]) {
    try {
      writeFileSync(
        component,
        original.replace('</style>', `.rogue { ${rogue}; }\n</style>`),
        'utf8',
      );
      assert.match(
        runDoctor(),
        /PageJourney\.vue` has a physical direction/,
        `a physical direction in a component style passed check 8: ${rogue}`,
      );
    } finally {
      writeFileSync(component, original, 'utf8');
    }
  }
  assert.match(
    doctorWithLupinCss('.rogue { padding-left: 4px; }'),
    /lupin\.css` has a physical direction/,
  );
  assert.doesNotMatch(built, /has a physical direction/);
});
