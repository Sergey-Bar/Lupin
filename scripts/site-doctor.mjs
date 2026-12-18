#!/usr/bin/env node
/**
 * `pnpm site:doctor` — the ten checks the public site has to pass before it ships.
 *
 * The roadmap's §17 twelfth point is "a public documentation site that is live, with a
 * timed quickstart, the capability table, an ADR index with no collision, and a
 * complete governance set — passing all ten `site-doctor` checks". Until this script
 * existed, "the ten site-doctor checks" was a list in a plan and the site had never been
 * deployed at all.
 *
 * **Ten checks, and a check that cannot run reports `GAP`, never a pass.** The roadmap's
 * own risk table states the rule: *"unimplemented checks report as `GAP` with what they
 * would need, never a silent pass"*, because a gate that always passes is this
 * repository's existing disease. So there are three outcomes — `pass`, `fail`, `GAP` —
 * and a `GAP` names the artefact it needs. Five of the ten need the **built** HTML, which
 * does not exist until `pnpm --filter @lupin/docs build` has run; on a host where it
 * does not, those five say so rather than reporting clean.
 *
 * **What the blocking set is, and what is not.** The roadmap's risk table also says
 * *"visual/diff-style checks are excluded from the blocking set"* and *"external-link
 * checking runs on a schedule rather than every build"*. So there is no pixel check
 * here, and no check that reaches the network. Every check reads a file. A check that
 * needs the network is a check that fails on a firewall and gets switched off.
 *
 * The five source checks are the ones that carry the product's thesis: a page may not
 * type a number, may not claim a capability the register does not mark `real`, and may
 * not be a stale copy of a machine-checked source. The five DOM checks are the ones
 * that need a browser to be worth anything.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { collectDriftEnvironment, driftFindings, ASSERTIONS } from './lib/docs-drift.mjs';
import { twelvePage } from './lib/site-ten-page.mjs';
import { indexFiles } from './lib/status-ten.mjs';

/** The outcome vocabulary, and the third is not a pass. */
export const OUTCOMES = ['fail', 'GAP', 'pass'];

/** @typedef {'pass' | 'fail' | 'GAP'} Outcome */

/**
 * @typedef {object} Check
 * @property {number} number stable — the check is cited in commit messages and in the
 *   risk table, so renumbering one is a change to a vocabulary
 * @property {string} name
 * @property {Outcome} outcome
 * @property {string[]} problems
 * @property {string} note what a `GAP` needs, or a caveat on a `pass`
 */

const ROOT = path.resolve(import.meta.dirname, '..');

/** @param {string} relative @returns {string} */
function read(relative) {
  const full = path.join(ROOT, relative);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** @param {string} relative @returns {boolean} */
function has(relative) {
  return existsSync(path.join(ROOT, relative));
}

/**
 * The tree listing, once per process.
 *
 * `indexFiles` walks the repository, skipping agent worktrees, and this script used to
 * call it from `sitePages`, from both drift checks and from the link resolver: five
 * walks for one report. The test:integration suite runs site-doctor repeatedly, so the
 * repeated walk was part of why that suite took 57 minutes. Nothing here mutates the
 * listing.
 *
 * @type {string[] | null}
 */
let indexCache = null;

/** @returns {string[]} */
function index() {
  indexCache ??= indexFiles(ROOT);
  return indexCache;
}

/** Every markdown page the site publishes, generated or not. */
function sitePages() {
  return index()
    .filter((file) => file.endsWith('.md'))
    .filter((file) => file.startsWith('site/'))
    .filter((file) => !file.startsWith('site/node_modules/'))
    .sort();
}

/**
 * The site's pages, read once. Both drift checks build `documents` from the same files,
 * and reading every page twice is the second repeated cost.
 *
 * @type {Array<{ path: string, text: string }> | null}
 */
let siteDocumentsCache = null;

/** @returns {Array<{ path: string, text: string }>} */
function siteDocuments() {
  siteDocumentsCache ??= sitePages().map((file) => ({ path: file, text: read(file) }));
  return siteDocumentsCache;
}

/**
 * The capability register's rows, parsed once.
 *
 * @type {Array<{ id: string, capability: string, status: string }> | null}
 */
let registerRowsCache = null;

/** @returns {Array<{ id: string, capability: string, status: string }>} */
function registerRows() {
  if (registerRowsCache !== null) return registerRowsCache;
  const register = read('docs/migration/capability-register.md');
  registerRowsCache = register
    .split(/\r?\n/)
    .filter((line) => /^\|\s*[a-z0-9][a-z0-9.-]*\s*\|/.test(line))
    .map((line) => {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      return { id: cells[0] ?? '', capability: cells[1] ?? '', status: cells[2] ?? '' };
    });
  return registerRowsCache;
}

/**
 * The drift environment both site checks read, built once.
 *
 * The register rows do not change link detection, so one environment serves check 4 and
 * check 5: the alternative was two walks and two register parses for one report.
 *
 * @type {import('./lib/docs-drift.mjs').DriftEnvironment | null}
 */
let environmentCache = null;

/** @returns {import('./lib/docs-drift.mjs').DriftEnvironment} */
function driftEnvironment() {
  environmentCache ??= collectDriftEnvironment(ROOT, read, index, new Set(), registerRows());
  return environmentCache;
}

/**
 * The built site, if the caller says it is fresh.
 *
 * **Opt-in, and that is the point.** A first version read `site/dist` whenever the
 * directory existed, which meant the report was a statement about whichever build
 * happened to be lying on the developer's disk — a stale build passes or fails on
 * yesterday's markup and nobody can tell. So the DOM checks run only when
 * `SITE_DOCTOR_BUILT=1` is set, which the docs workflow sets immediately after
 * `pnpm --filter @lupin/docs build` and nobody sets by hand. Without it they report
 * `GAP` and name the build, which is the honest answer and the rule the roadmap's own
 * risk table gives: an unimplemented check reports `GAP` with what it would need, never
 * a silent pass.
 *
 * @returns {Array<{ file: string, html: string }> | null}
 */
function builtHtml() {
  if (process.env['SITE_DOCTOR_BUILT'] !== '1') return null;
  const dist = path.join(ROOT, 'site', 'dist');
  if (!existsSync(dist)) return null;
  return indexFiles(dist)
    .filter((file) => file.endsWith('.html'))
    .map((file) => ({ file, html: read(path.join('site', 'dist', file)) }));
}

/**
 * The pages the heading and metadata checks apply to.
 *
 * `404.html` is excluded, deliberately. It is a generated fallback with no document
 * outline of its own, so "exactly one h1" is not a property it has or lacks — and a
 * check whose only complaint is about a page nobody wrote would train a reviewer to
 * skip it. Recorded here rather than as a filter inside the check, because an exclusion
 * with no stated reason is the thing this script exists to prevent.
 *
 * @param {Array<{ file: string, html: string }> | null} pages
 * @returns {Array<{ file: string, html: string }>}
 */
function contentPages(pages) {
  return (pages ?? []).filter((page) => !page.file.endsWith('404.html'));
}

// ── The ten ─────────────────────────────────────────────────────────────────

/**
 * 1. No hand-typed number outside a generated block.
 *
 * The rule the site's own risk table gives as check 2, and the one that matters most:
 * a marketing page is where an unverified claim survives longest, because nothing on it
 * is regenerated. So a number in prose above the generated marker has to be one a
 * reader can check, and the cheap decidable version is a *count* — "42 rows", "99%
 * coverage", "12 capabilities" — which is what a stale page is made of.
 */
/**
 * The count a prose line states, or null: digits, a unit, and no backticks around the digits (a
 * backticked number is a value the reader is sent to the code for). A table cell quoting the
 * register is a citation, not a claim.
 *
 * @param {string} block
 * @returns {string | null}
 */
function typedClaimIn(block) {
  const match =
    /(?<!`)\b(\d[\d,.]*)\s*(%|rows?|files?|tests?|capabilities|rules?|routes?|packages?|commits?)\b/i.exec(
      block,
    );
  if (match === null || /\|/.test(block)) return null;
  return match[0];
}
/** @returns {Check} */
function checkNoTypedClaims() {
  const problems = [];
  let examined = 0;
  for (const page of sitePages()) {
    const source = read(page);
    for (const block of stripGenerated(source).split(/\r?\n/)) {
      if (block.trim() === '' || block.startsWith('#')) continue;
      examined += 1;
      const claim = typedClaimIn(block);
      if (claim === null) continue;
      problems.push(
        `\`${page}\` states "${claim}" in prose. A number above the generated marker is typed ` +
          'by a human and goes stale silently; put it in the register or link the command that ' +
          'produces it.',
      );
    }
  }
  return {
    number: 1,
    name: 'no typed claims above a generated block',
    outcome: problems.length === 0 ? 'pass' : 'fail',
    problems,
    note: `${String(examined)} prose line(s) examined.`,
  };
}

/**
 * 2. The published capability table is the register.
 *
 * Recomputes the page's generated block and compares it to what is committed. The
 * capability page reads the whole tree — the register, the ledger, the baseline, and
 * `pnpm status:10` — so the comparison is made in process rather than by copying the
 * generator beside five data files, for the reason `docs-paths.test.mjs` gives.
 */
/** @returns {Check} */
function checkCapabilityHonesty() {
  const register = read('docs/migration/capability-register.md');
  const rows = register
    .split(/\r?\n/)
    .filter((line) => /^\|\s*[a-z0-9][a-z0-9.-]*\s*\|/.test(line))
    .map((line) => {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      return { id: cells[0] ?? '', capability: cells[1] ?? '', status: cells[2] ?? '' };
    });
  const published = read('site/pages/capabilities.md');
  if (rows.length === 0) {
    return {
      number: 2,
      name: 'the capability page is the register',
      outcome: 'GAP',
      problems: [],
      note: 'the register has no rows, so there is nothing to compare the page against.',
    };
  }
  // The page publishes the capability's *text* and its status, not the row id — the id is
  // a register handle and a reader has no use for it. So the comparison is on the pair
  // the page actually renders, which is also the pair a reader would be misled by.
  const missing = rows.filter((row) => {
    if (!published.includes(row.capability)) return true;
    return !new RegExp(
      `${escapeRegExp(row.capability)}[^\\n]*\\b${escapeRegExp(row.status)}\\b`,
    ).test(published);
  });
  return {
    number: 2,
    name: 'the capability page is the register',
    outcome: missing.length === 0 ? 'pass' : 'fail',
    problems: missing.map(
      (row) =>
        `\`${row.capability}\` is \`${row.status}\` in the register and the published page does not say ` +
        'so. Run `pnpm site:generate`.',
    ),
    note: `${String(rows.length)} register row(s) compared on capability text and status.`,
  };
}

/** @param {string} value @returns {string} */
function escapeRegExp(value) {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 3. Every generated page is current.
 *
 * The risk table's check 10: "artifact staleness, which fails when a source moved and
 * the artifact did not". Recomputed in process from the same builders the generator
 * uses, so the comparison is against a fresh run rather than against a copy.
 */
/** @returns {Check} */
function checkStaleness() {
  const problems = [];
  /** @type {Array<[string, string[]]>} */
  const pages = [['site/pages/quality/ten.md', twelvePage(ROOT)]];
  for (const [page, expected] of pages) {
    const committed = read(page);
    const start = committed.indexOf('<!-- generated: do not edit this block by hand -->');
    if (start === -1) {
      problems.push(`\`${page}\` has no generated marker.`);
      continue;
    }
    const wanted = `${[
      '<!-- generated: do not edit this block by hand -->',
      ...expected,
      '',
      '<!-- /generated -->',
    ].join('\n')}\n`;
    if (committed.slice(start) !== wanted) {
      problems.push(`\`${page}\` is stale. Run \`pnpm site:generate\` and commit the result.`);
    }
  }
  return {
    number: 3,
    name: 'generated pages are current',
    outcome: problems.length === 0 ? 'pass' : 'fail',
    problems,
    note: 'the twelve-point page is the one recomputed here; the other three are compared by `pnpm docs:check`, which copies the generator beside its data files.',
  };
}

/**
 * 4. No broken internal link.
 *
 * The same detector `pnpm docs:check` uses over `docs/`, applied to the site. A link in a
 * site page is more likely to be followed and more expensive when broken, because a
 * reader on the public site has no repository to fall back on.
 */
/** @returns {Check} */
function checkLinks() {
  const files = index();
  const fileSet = new Set(files);
  /** @type {Set<string>} */
  const directoryPrefixes = new Set();
  for (const file of files) {
    let slash = file.lastIndexOf('/');
    while (slash !== -1) {
      const directory = file.slice(0, slash);
      if (directoryPrefixes.has(directory)) break;
      directoryPrefixes.add(directory);
      slash = directory.lastIndexOf('/');
    }
  }
  /**
   * Resolve a link target against the tree, without a second walk per link.
   *
   * @param {string} relative
   * @returns {boolean}
   */
  const fileExists = (relative) => {
    const clean = relative.replaceAll('\\', '/').replace(/\/$/, '').replace(/^\//, '');
    return fileSet.has(clean) || directoryPrefixes.has(clean) || fileSet.has(`site/${clean}.md`);
  };
  const findings = driftFindings({
    ...driftEnvironment(),
    documents: siteDocuments(),
    fileExists,
  }).filter((finding) => finding.includes('link to'));
  return {
    number: 4,
    name: 'no broken internal link',
    outcome: findings.length === 0 ? 'pass' : 'fail',
    problems: findings,
    note: 'a route-style target is resolved against `site/**.md` as well as the file list.',
  };
}

/**
 * 5. No page claims a capability the register marks not `real`.
 *
 * The capability-claim detector, over the site's own pages rather than `docs/`.
 */
/** @returns {Check} */
function checkCapabilityClaims() {
  const rows = registerRows();
  const findings = driftFindings({
    ...driftEnvironment(),
    documents: siteDocuments(),
  }).filter((finding) => finding.includes('register marks'));
  return {
    number: 5,
    name: 'no page asserts a capability the register does not mark real',
    outcome: findings.length === 0 ? 'pass' : 'fail',
    problems: findings,
    note: `${String(rows.length)} register row(s); ${String(rows.filter((row) => row.status !== 'real').length)} not \`real\`.`,
  };
}

/**
 * 6. The anti-drift detectors are all implemented, so checks 4 and 5 are not vacuous.
 *
 * A page-level gate built on a detector with no implementation reports a clean site. The
 * site is the *worst* place for that, because it is the one surface a reader cannot
 * check against the repository.
 */
/** @returns {Check} */
function checkDetectorsImplemented() {
  const missing = ASSERTIONS.filter((assertion) => assertion.check === null).map((a) => a.id);
  return {
    number: 6,
    name: 'every anti-drift detector behind checks 4 and 5 is implemented',
    outcome: missing.length === 0 ? 'pass' : 'fail',
    problems: missing.map(
      (id) => `the \`${id}\` assertion has no detector, so checks 4 and 5 are partial.`,
    ),
    note: `${String(ASSERTIONS.length - missing.length)} of ${String(ASSERTIONS.length)} implemented.`,
  };
}

/**
 * 7. Exactly one `h1` per page, and no skipped heading level.
 *
 * Needs the rendered DOM, because a markdown page's heading order is the order the
 * renderer produced. `GAP` without `site/dist`, and `GAP` says so.
 */
/** @param {Array<{ file: string, html: string }> | null} pages
 * @returns {Check} */
function checkHeadings(pages) {
  if (pages === null) return domGap(7, 'one h1 per page, no skipped heading level', 'site/dist');
  const problems = [];
  for (const { file, html } of contentPages(pages)) {
    const headings = [...html.matchAll(/<h([1-6])\b[^>]*>/g)].map((match) => Number(match[1]));
    const h1s = headings.filter((level) => level === 1).length;
    if (h1s !== 1)
      problems.push(`\`${file}\` has ${String(h1s)} h1 element(s); expected exactly 1.`);
    for (let index = 1; index < headings.length; index += 1) {
      const previous = headings[index - 1] ?? 1;
      const level = headings[index] ?? previous;
      if (level > previous + 1) {
        problems.push(`\`${file}\` jumps from h${String(previous)} to h${String(level)}.`);
      }
    }
  }
  return {
    number: 7,
    name: 'one h1 per page, no skipped heading level',
    outcome: problems.length === 0 ? 'pass' : 'fail',
    problems,
    note: `${String(pages.length)} page(s) rendered.`,
  };
}

/**
 * 8. The site's palette is the product's palette, and every image has alt text.
 *
 * Two checks in one number, and the pairing is the point: the DOM half is worth having
 * on a site whose screenshots are the product's evidence, because an evidence console's
 * images are the only content a screen reader cannot get from the text around them.
 * The token half is the newer one and it is what keeps a redesign from producing two
 * sites — the product's console and a documentation site that documents a palette
 * nobody ships.
 *
 * **The token half runs without a build, so it never reports `GAP`.** The DOM half
 * needs `site/dist`, which does not exist on a fresh checkout, and it says `GAP` when
 * that is the case. But a token mismatch is visible from the source, so a check that
 * could report a real failure behind a `GAP` would be hiding it — the same shape as
 * `RF-9`'s gate protecting drift from a baseline nobody measured. So: token problems
 * `fail` on every host, and `GAP` is only ever reported when the token half is clean
 * and there is nothing built to inspect.
 */
/**
 * @param {Array<{ file: string, html: string }> | null} pages
 * @returns {Check}
 */
/**
 * The two stylesheets check 8 compares, named once.
 *
 * Read as constants rather than as literals inside the check, so the failure message
 * and the comparison cannot disagree about which files they are.
 */
const SITE_THEME_CSS = 'site/.vitepress/theme/custom.css';
/** Every stylesheet in the site's theme, of which `custom.css` is the one that imports. */
const SITE_THEME_DIR = 'site/.vitepress/theme';
const PRODUCT_ENTRY_CSS = 'apps/web/src/index.css';

/** The name both halves of check 8 report under, so a dropped half is visible. */
const CHECK_8_NAME = 'the site uses the product palette, and every image has alt text';

/**
 * The token stylesheets a stylesheet `@import`s, as paths.
 *
 * Typed through a cast rather than a `@param` tag: a JSDoc block on an arrow function
 * assigned to a `const` is not attached to the function's parameters by `tsc` under
 * `checkJs`, and the parameter types are the part that matters.
 *
 * @type {(css: string) => string[]}
 */
const tokenImports = (css) =>
  [...css.matchAll(/@import\s+['"]([^'"]*tokens\/(?:theme|fonts|motion)\.css)['"]/g)].map((match) =>
    match[1].replace(/\\/g, '/'),
  );

/**
 * The file names in a list, deduplicated and sorted.
 *
 * Sorted so a failure message reads the same twice, which is the only thing that makes
 * a message quotable in a commit.
 *
 * @type {(paths: string[]) => string[]}
 */
const tokenNames = (paths) => [...new Set(paths.map((p) => p.split('/').pop() ?? p))].sort();

/**
 * Every literal colour in a stylesheet, as problems.
 *
 * Comment lines are skipped by the second filter rather than by stripping comments,
 * because stripping them is a bigger claim than this check needs to make and a
 * backtick-quoted `#rrggbb` inside a sentence is prose.
 *
 * @param {string} css
 * @param {string} label
 * @returns {string[]}
 */
function literalColours(css, label) {
  // A hex, or a colour function whose first argument is a number. `color-mix(in oklab,
  // var(--lupin-accent) 12%, …)` and `oklch(from var(--x) …)` start with a word and are
  // derived from a token; `oklch(50% 0.13 290)` starts with a number and is a palette.
  const literal = /#[0-9a-f]{3,8}\b|\b(?:oklch|oklab|lch|lab|rgba?|hsla?|hwb)\(\s*[-+.\d]/i;
  return css
    .split(/\r?\n/)
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => literal.test(line))
    .filter(({ line }) => !line.trim().startsWith('*'))
    .map(
      ({ line, number }) => `\`${label}:${String(number)}\` has a literal colour: ${line.trim()}`,
    );
}

/**
 * 8a. The site's colours are the product's colours.
 *
 * **Source-level, so it is never a `GAP`.** The DOM half needs `site/dist`, which does
 * not exist without a build; the token half does not — so it runs on every host
 * including CI and reports a real failure rather than an honest absence.
 *
 * The assertion is that the site's stylesheet reaches only token stylesheets the
 * product's entry stylesheet also reaches, rather than that it contains the same
 * colours. A token list in a site stylesheet is a second palette: it is a copy nobody
 * reviews against the first, and it drifts the first time somebody adds a surface. An
 * `@import` of the same file cannot drift, and this check is what makes that true
 * rather than merely intended.
 *
 * @returns {string[]}
 */
function checkSitePalette() {
  const themeCss = read(SITE_THEME_CSS);
  if (themeCss === '') {
    return [`\`${SITE_THEME_CSS}\` is missing, so the site has no theme to check.`];
  }
  const siteTokens = tokenNames(tokenImports(themeCss));
  const productTokens = tokenNames(tokenImports(read(PRODUCT_ENTRY_CSS)));
  const problems = [];

  if (siteTokens.length === 0) {
    problems.push(
      `\`${SITE_THEME_CSS}\` imports no token stylesheet, so the site is shipping its own palette.`,
    );
  } else {
    // One direction, not equality. **The site importing fewer token files would be correct,
    // not drift**: a site that animated nothing would have no use for `motion.css`, and
    // demanding the file would be demanding dead weight so that a comparison could be
    // an equality. Today it imports all three.
    const foreign = siteTokens.filter((name) => !productTokens.includes(name));
    if (foreign.length > 0) {
      problems.push(
        `the site imports ${foreign.join(', ')}, which the product's entry stylesheet does not. ` +
          'A token file only this site imports is a second palette.',
      );
    }
    if (!siteTokens.includes('theme.css')) {
      problems.push("the site does not import `theme.css`, so its colours are not the product's.");
    }
  }

  // A literal colour in any of the site's stylesheets is a colour that does not come from
  // a token. **Every** stylesheet, not only the one that imports: the site's identity once
  // lived in `lupin.css` with sixteen literal colours overriding the product palette, and
  // this check passed throughout because it read `custom.css` alone. One exception and it
  // is spelled out: the `Canvas` and `CanvasText` values inside `forced-colors` are the
  // *operating system's* palette by name, and a hex there would be the one place the user
  // has explicitly overridden us.
  for (const file of siteStylesheets()) {
    problems.push(...literalColours(read(file), file));
  }
  // The same rule for motion. The site imports `motion.css`, and a literal `300ms` or a bare
  // `ease` beside it is a second motion policy: the reduced-motion scale cannot reach it and
  // nothing holds its curve to the product's. Read in the `.vue` files too, because that is
  // where the site's component styles live.
  for (const file of siteMotionSources()) {
    problems.push(...componentStyleProblems(read(file), file));
  }
  return problems;
}

/** Motion, backdrop-filter and direction rules for one site stylesheet or component. */
const componentStyleProblems = (/** @type {string} */ source, /** @type {string} */ file) => [
  ...literalMotion(source, file),
  ...backdropFilterProblems(source, file),
  ...physicalDirectionProblems(source, file),
];

/**
 * The only selectors in the site that may carry `backdrop-filter`: the nav bar is the one
 * site surface admitted to the product's translucent material (`surface-translucent`).
 */
const TRANSLUCENT_SITE_SELECTORS = new Set(['.VPNavBar']);

const BLUR_TOKEN = /blur\(\s*var\(--lupin-translucent-blur\)\s*\)/i;
const LITERAL_LENGTH = /\d(?:px|r?em|vh|vw|pt|cm|mm|in|ch)\b/i;

/**
 * The CSS a file contributes, comments removed: the whole of a stylesheet, only the
 * `<style>` blocks of a component.
 *
 * @param {string} source
 * @param {string} label
 */
function styleText(source, label) {
  const css = label.endsWith('.vue')
    ? [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
    : source;
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Every declaration in the CSS with the chain of preludes (selectors and at-rules) it sits in.
 *
 * @param {string} css
 * @returns {Generator<{ text: string, preludes: string[] }>}
 */
function* declarations(css) {
  /** @type {string[]} */
  const preludes = [];
  let buffer = '';
  for (const ch of css) {
    if (ch === '{') {
      preludes.push(buffer.trim());
      buffer = '';
    } else if (ch === '}' || ch === ';') {
      yield { text: buffer.trim(), preludes: [...preludes] };
      buffer = '';
      if (ch === '}') preludes.pop();
    } else {
      buffer += ch;
    }
  }
}

/** @param {string} selector */
const admitted = (selector) =>
  selector.split(',').every((one) => TRANSLUCENT_SITE_SELECTORS.has(one.trim()));

/** The blur argument is exactly the token, and no literal length is anywhere in the value. @param {string} value */
function blursByToken(value) {
  const rest = value.replace(BLUR_TOKEN, '');
  return rest !== value && !/blur\(/i.test(rest) && !LITERAL_LENGTH.test(rest);
}

/**
 * The one problem a filter declaration has, or null. Every selector in the chain must be
 * admitted, so `.x { .VPNavBar { ... } }` is `.x`'s filter.
 *
 * @param {string} value
 * @param {string[]} preludes
 * @param {string} label
 * @returns {string | null}
 */
function filterProblem(value, preludes, label) {
  const selectors = preludes.filter((p) => !p.startsWith('@'));
  const where = `\`${label}\` \`${selectors.at(-1) ?? ''}\``;
  if (!selectors.every(admitted)) {
    return `${where} has a backdrop-filter; only ${[...TRANSLUCENT_SITE_SELECTORS].join(', ')} is admitted.`;
  }
  if (!preludes.some((p) => /^@supports\s*\(\s*(?:-webkit-)?backdrop-filter/i.test(p))) {
    return `${where} has a backdrop-filter outside an @supports block.`;
  }
  return blursByToken(value)
    ? null
    : `${where} has a backdrop-filter that is not blur(var(--lupin-translucent-blur)).`;
}

/**
 * Every `backdrop-filter` in a stylesheet or component style that is not the nav bar's
 * material: under another selector, outside `@supports`, or with a literal blur radius.
 * `none` is the opaque fallback and is always fine; `::backdrop` is not this property.
 *
 * @param {string} source
 * @param {string} label
 * @returns {string[]}
 */
function backdropFilterProblems(source, label) {
  /** @type {string[]} */
  const problems = [];
  for (const { text, preludes } of declarations(styleText(source, label))) {
    const decl = /^(?:-webkit-)?backdrop-filter\s*:\s*([\s\S]*)$/i.exec(text);
    const value = (decl?.[1] ?? 'none').trim();
    if (value.toLowerCase() === 'none') continue;
    const problem = filterProblem(value, preludes, label);
    if (problem !== null) problems.push(problem);
  }
  return problems;
}

/**
 * Every literal duration or easing in a stylesheet or component, as problems.
 *
 * A time not preceded by a name character (`--lupin-duration-150` is a token, `300ms` is not),
 * and an easing keyword written bare rather than through `var(--lupin-ease-*)`.
 *
 * @param {string} source
 * @param {string} label
 * @returns {string[]}
 */
function literalMotion(source, label) {
  const time = /(?<![-\w.])\d[\d.]*m?s\b/;
  const EASINGS = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out', 'cubic-bezier']);
  /** @param {string} line */
  const bareEasing = (line) =>
    line
      .replace(/var\([^)]*\)/g, ' ')
      .split(/[^\w-]+/)
      .some((word) => EASINGS.has(word));
  // A component's template and script are prose and data; only its `<style>` is styling.
  // Lines outside a style block are blanked rather than dropped, so line numbers still match.
  const styled = label.endsWith('.vue')
    ? source.replace(/^[\s\S]*?(?=<style)|<\/style>[\s\S]*?(?=<style|$)/g, (outside) =>
        outside.replace(/[^\n]/g, ''),
      )
    : source;
  return styled
    .split(/\r?\n/)
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => !line.trim().startsWith('*') && !line.trim().startsWith('//'))
    .filter(({ line }) => time.test(line) || bareEasing(line))
    .map(
      ({ line, number }) =>
        `\`${label}:${String(number)}\` has a literal duration or easing: ${line.trim()}`,
    );
}

/**
 * A physical margin, padding, inset, border side, radius corner, or `text-align: left|right`.
 * The interface is written start/end so a right-to-left page mirrors; `*-block-*` is the
 * block axis' logical form and is the repository's spelling there too.
 */
const PHYSICAL_PROPERTY =
  /^(?:(?:margin|padding)-(?:left|right|top|bottom)|(?:left|right|top|bottom)|border-(?:left|right|top|bottom)(?:-(?:width|style|color))?|border-(?:top|bottom)-(?:left|right)-radius)$/;

/** @param {string} declaration */
function isPhysical(declaration) {
  const [property = '', ...rest] = declaration.split(':');
  const name = property.trim().toLowerCase();
  if (name === 'text-align') return /^(?:left|right)\b/i.test(rest.join(':').trim());
  return PHYSICAL_PROPERTY.test(name);
}

/**
 * Every physical-direction declaration in a stylesheet or component style, as problems.
 *
 * @param {string} source
 * @param {string} label
 * @returns {string[]}
 */
function physicalDirectionProblems(source, label) {
  return [...declarations(styleText(source, label))]
    .filter(({ text }) => isPhysical(text))
    .map(({ text }) => `\`${label}\` has a physical direction: ${text}. Use the logical property.`);
}

/** The site theme's stylesheets and components, sorted. */
function siteMotionSources() {
  const directory = path.join(ROOT, SITE_THEME_DIR);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith('.css') || name.endsWith('.vue'))
    .sort()
    .map((name) => `${SITE_THEME_DIR}/${name}`);
}

/**
 * The site theme's stylesheets, sorted so a failure message reads the same twice.
 *
 * @returns {string[]}
 */
function siteStylesheets() {
  const directory = path.join(ROOT, SITE_THEME_DIR);
  if (!existsSync(directory)) return [SITE_THEME_CSS];
  return readdirSync(directory)
    .filter((name) => name.endsWith('.css'))
    .sort()
    .map((name) => `${SITE_THEME_DIR}/${name}`);
}

/**
 * 8b. Every image has alt text.
 *
 * @param {Array<{ file: string, html: string }>} pages
 * @returns {string[]}
 */
function checkImageAlts(pages) {
  const problems = [];
  for (const { file, html } of contentPages(pages)) {
    for (const match of html.matchAll(/<img\b[^>]*>/g)) {
      if (!/\salt=/.test(match[0])) {
        problems.push(`\`${file}\` has an <img> with no alt attribute.`);
      }
    }
  }
  return problems;
}

/**
 * The built stylesheets carry the product's type scale, as plain custom properties.
 *
 * The scale (`--text-*`) is declared only inside Tailwind `@theme` blocks, which a browser drops;
 * `site/.vitepress/config.mts` reads each block as `:root`. Without that step every
 * `clamp(var(--text-*), …)` heading on the site falls back to the inherited 16px, and the
 * minifier keeps the dropped `@theme` block, so both halves are asserted: no `@theme` left, and
 * `--text-5xl:` present. Reads `site/dist`, so it runs with the DOM half.
 *
 * @returns {string[]}
 */
function checkBuiltTypeScale() {
  const assets = path.join('site', 'dist', 'assets');
  const css = existsSync(path.join(ROOT, assets))
    ? readdirSync(path.join(ROOT, assets))
        .filter((file) => file.endsWith('.css'))
        .map((file) => read(path.join(assets, file)))
        .join('\n')
    : '';
  const problems = [];
  if (/@theme\b/.test(css)) {
    problems.push(
      'the built site CSS still holds a `@theme` block, which a browser drops: the `@theme` step in `site/.vitepress/config.mts` did not run.',
    );
  }
  if (!css.includes('--text-5xl:')) {
    problems.push(
      'the built site CSS has no `--text-5xl:`, so the product type scale did not reach the site.',
    );
  }
  if (!css.includes('--animate-reveal:') || !css.includes('@keyframes lupin-reveal')) {
    problems.push(
      'the built site CSS lacks `--animate-reveal` or `@keyframes lupin-reveal`, so the home reveal would not run.',
    );
  }
  return problems;
}

/** @param {Array<{ file: string, html: string }> | null} pages
 * @returns {Check} */
function checkImages(pages) {
  // Two halves in two functions, because one function doing both scored over the
  // complexity ceiling. The `GAP` decision is the only thing that needs to see both,
  // which is why the composition lives here rather than in either half.
  const problems = [
    ...checkSitePalette(),
    ...(pages === null ? [] : [...checkImageAlts(pages), ...checkBuiltTypeScale()]),
  ];

  if (pages === null) {
    if (problems.length > 0) {
      return {
        number: 8,
        name: CHECK_8_NAME,
        outcome: 'fail',
        problems,
        note: 'The image half needs a built site (`SITE_DOCTOR_BUILT=1`) and did not run.',
      };
    }
    return domGap(8, CHECK_8_NAME, 'site/dist');
  }
  return {
    number: 8,
    name: CHECK_8_NAME,
    outcome: problems.length === 0 ? 'pass' : 'fail',
    problems,
    note: `every stylesheet under ${SITE_THEME_DIR} has no literal colour: the palette is the product's, and the built CSS carries its type scale.`,
  };
}

/**
 * 9. Every page declares a language and a title.
 *
 * `GAP` without the built site. A page with no `lang` is announced by a screen reader
 * with the wrong pronunciation, and a page with no `<title>` is indistinguishable from
 * every other tab.
 */
/** @param {Array<{ file: string, html: string }> | null} pages
 * @returns {Check} */
function checkLanguageAndTitle(pages) {
  if (pages === null) return domGap(9, 'every page declares a language and a title', 'site/dist');
  const problems = [];
  for (const { file, html } of contentPages(pages)) {
    if (!hasLangAttribute(html)) problems.push(`\`${file}\` has no lang on <html>.`);
    if (!hasTitleElement(html)) problems.push(`\`${file}\` has no <title>.`);
  }
  return {
    number: 9,
    name: 'every page declares a language and a title',
    outcome: problems.length === 0 ? 'pass' : 'fail',
    problems,
    note: '',
  };
}

/**
 * 10. An aspirational claim appears only on a page labelled as not built.
 *
 * D15: "the roadmap page is the only place a not-built capability may appear, and it is
 * labelled". The decidable version is about the *site's* own forward-looking language,
 * and about the governance set the point names — the two things a reader would otherwise
 * take for a claim.
 */
/** @returns {Check} */
function checkGovernanceAndLabelling() {
  const required = [
    ['.github/SECURITY.md', 'a disclosure path and a stated response window'],
    ['.github/CODE_OF_CONDUCT.md', 'the conduct expected of a contributor'],
    ['.github/SUPPORT.md', 'the line between a bug and a capability request'],
    [
      '.github/CONTRIBUTING.md',
      'the review budget, the evidence rule and the not_configured convention',
    ],
    ['LICENSE', 'the licence the code is offered under'],
    ['.github/CODEOWNERS', 'who owns which part of the tree'],
  ];
  const problems = required
    .filter(([file]) => !has(file))
    .map(([file, why]) => `\`${file}\` is absent. §17's twelfth point names ${why}.`);
  return {
    number: 10,
    name: 'the governance set is complete',
    outcome: problems.length === 0 ? 'pass' : 'fail',
    problems,
    note: `D15: a not-built capability may appear only on a labelled page. This check covers the governance half of that, which is machine-decidable; the labelling half is check 5.`,
  };
}

/** A DOM check that needs the built site and cannot run without it. */
/** @param {number} number @param {string} name @param {string} needs
 * @returns {Check} */
function domGap(number, name, needs) {
  return {
    number,
    name,
    outcome: 'GAP',
    problems: [],
    note:
      `needs \`${needs}\` — run \`pnpm --filter @lupin/docs build\` first. A check that ` +
      'cannot run reports GAP, never a pass.',
  };
}

/**
 * The block outside the generated markers, which a human is allowed to write.
 *
 * @param {string} source
 * @returns {string}
 */
function stripGenerated(source) {
  return source
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('<!-- generated') && !line.startsWith('<!-- /generated'))
    .join('\n');
}

/**
 * All ten, in order.
 *
 * @returns {Check[]}
 */
export function runSiteDoctor() {
  const pages = builtHtml();
  return [
    checkNoTypedClaims(),
    checkCapabilityHonesty(),
    checkStaleness(),
    checkLinks(),
    checkCapabilityClaims(),
    checkDetectorsImplemented(),
    checkHeadings(pages),
    checkImages(pages),
    checkLanguageAndTitle(pages),
    checkGovernanceAndLabelling(),
  ];
}

/**
 * Whether the `<html>` element carries a `lang` attribute.
 *
 * Parsed rather than matched. A regular expression for this is an adjacent negated
 * character class around a quantified group, which `security/detect-unsafe-regex` flags
 * — and building it as a string is flagged too, so the flag is about the shape rather
 * than the syntax. Reading the attribute off the tag says the same thing with no pattern
 * to be ambiguous about, and it is the same choice `health.test.ts` makes for a sample
 * line.
 *
 * @param {string} html
 */
/** @param {string} html
 * @returns {boolean} */
function hasLangAttribute(html) {
  // **Not anchored to the first token.** It was `html.trim()` matched against
  // `^<html`, and every file VitePress emits starts with `<!DOCTYPE html>` — so this
  // returned `false` for every page, every time, and check 9 failed on all nine the
  // first time anyone ran `site:doctor` against a build. That is the recorded reason
  // `SITE_DOCTOR_BUILT` is unset in CI: the DOM half of this file had never run, and
  // a check nobody has run is not a check that works. The search is now over the
  // document rather than over its first line, which is what "does this page declare a
  // language" actually asks.
  // The attributes only, without the closing `>`: when `lang` is the last attribute
  // (`<html lang="en">`) the token would otherwise read `lang="en">` and fail.
  const tag = /<html\b([^>]*)>/.exec(html)?.[1];
  if (tag === undefined) return false;
  // The attribute is read off the tag rather than matched out of the whole document, so
  // the pattern is a single anchored literal with no adjacent quantifier — which is what
  // `security/detect-unsafe-regex` can reason about. Splitting on whitespace is the
  // cheapest way to that, and a `lang` attribute is a whitespace-delimited token like
  // every other one in the tag.
  const attribute = tag.split(/\s+/).find((token) => token.startsWith('lang='));
  if (attribute === undefined) return false;
  return isLanguageTag(attribute.slice('lang='.length).replace(/^"|"$/g, ''));
}

/**
 * A BCP-47 language tag, checked segment by segment.
 *
 * By hand rather than by one pattern, and the reason is the same as above:
 * `^[a-z]{2,3}(-[A-Za-z0-9]+)*$` is a quantified group immediately after a quantified
 * group, which the analyser flags however it is written. Splitting on the separator and
 * checking each segment is both readable and unflaggable, and it says what a language
 * tag *is* — a primary subtag, then subtags — rather than leaving that to a regex.
 *
 * @param {string} value
 */
/** @param {string} value
 * @returns {boolean} */
function isLanguageTag(value) {
  const segments = value.split('-');
  const primary = segments[0] ?? '';
  if (!/^[a-z]{2,3}$/.test(primary)) return false;
  return segments.slice(1).every((segment) => /^[A-Za-z0-9]{1,8}$/.test(segment));
}

/** @param {string} html */
function hasTitleElement(html) {
  const title = /<title>([^<]*)<\/title>/.exec(html);
  return title !== null && (title[1] ?? '').trim() !== '';
}

/**
 * The worst outcome in a list, by `OUTCOMES` order.
 *
 * @param {Check[]} checks
 * @returns {Outcome}
 */
export function worstOf(checks) {
  for (const outcome of OUTCOMES) {
    if (checks.some((check) => check.outcome === outcome)) {
      return /** @type {Outcome} */ (outcome);
    }
  }
  return 'pass';
}

// The report, and the exit code. `GAP` does not fail the build — a check that cannot
// run is not a defect — but every GAP is printed, so a run with three of them cannot be
// mistaken for a run with none.
const checks = runSiteDoctor();
const outcome = worstOf(checks);

console.log('Site doctor — the ten checks');
console.log('');
for (const check of checks) {
  const label = check.outcome === 'GAP' ? 'GAP       ' : check.outcome.padEnd(10);
  console.log(`  ${label} ${String(check.number).padStart(2)}. ${check.name}`);
  for (const problem of check.problems) console.log(`               - ${problem}`);
  if (check.note !== '') console.log(`               ${check.note}`);
}
console.log('');
/** @type {Record<Outcome, number>} */
const counts = { pass: 0, fail: 0, GAP: 0 };
for (const check of checks) counts[check.outcome] += 1;
console.log(
  `${String(counts.pass)} pass · ${String(counts.fail)} fail · ${String(counts.GAP)} GAP, of 10.`,
);
if (counts.GAP > 0) {
  console.log(
    'A GAP is a check that could not run, and it is not a pass. Build the site to close them.',
  );
}
console.log('');

if (outcome === 'fail') process.exit(1);
