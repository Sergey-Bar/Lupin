# The public site, in the app's new design — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Written:** 2026-12-11, from `main` at `c9b01ba6`.

**For the owner (Hebrew, one paragraph).** המטרה: האתר הציבורי (`site/`) צריך לשכנע אנשים חדשים, ולהיראות ולהרגיש כמו האפליקציה החדשה: פס הסטטוס, Inter Display, החומר השקוף והאור של המעטפת. "אתר ב-10K" כאן לא אומר אפקטים. הוא אומר מוצר אמיתי בצילומים חדים ועדכניים, טיפוגרפיה מדויקת, מרווחים נדיבים, תנועה שקטה, אפס שגיאות בכל שפה וכל רוחב מסך, וכל טענה ניתנת לבדיקה. התוכנית בנויה בשישה גלים, וכל גל נסגר כשהבדיקות שלו ירוקות.

**Goal:** A first-time visitor lands, understands in five seconds what Lupin decides for them, sees the real current product, and installs it — on every locale, width and theme, inside every design gate this repository already enforces.

**Architecture:** The site stays VitePress 1.6 with a custom theme. It keeps importing the product's `theme.css`, `fonts.css` and `motion.css` and adds layout only. Product screenshots stop being hand-taken files in `docs/assets/` and become a reproducible capture of the running app with seeded demo data, committed under `site/public/shots/` with a manifest. The English home and the 19 localized homes become one component driven by a string table.

**Tech Stack:** VitePress 1.6.4, Vue 3.5, plain CSS over `@lupin/ui` tokens, Playwright (already installed) for the capture and the layout checks, `node:test` for the site tests in `site/tests/`.

**Spec:** this file. The owner asked for "the whole site in the app's new design, 10/10, convincing new people" (2026-12-11). There is no separate design doc. The design decisions are in §1, and the ones that are my call are marked.

## 0. What the audit found (2026-12-11, dev server at 1024px, both themes, `en` and `he`)

1. **The site does not build on `main`.** `site/guide/not-covered.md:3` has an unquoted `:` in its `description`, so VitePress's YAML parser throws. The `Docs` workflow has failed on every push since `66dcc077`, so the public site has not deployed since then. Quoted locally during the audit; Task 1 commits it.
2. **The product screenshots sell an empty, older product.** `docs/assets/focus.png` and `insights.png` (2026-11-12) are dark, nearly empty, of different heights, and predate the 2026-11-28 token pass. They sit in a fake three-dot window bar.
3. **The localized homes are a different, older page.** `/he/` has a different headline, a black button (not the brand blue), and a screenshot whose primary button is the retired violet.
4. **The new app design is missing from the site.** There is no `font-display` (Inter Display) on any heading or number, no status band, no translucent chrome, and the shell glow is used once in `lupin.css:790`.
5. **Docs pages carry older patterns.** The `PageJourney` card uses a letter-spaced uppercase mono kicker (the app removed uppercase labels, `frontend-polish-audit.md` finding 1). The journey title repeats the page's `h1` directly below it.
6. **The theme default contradicts its own comment.** `custom.css` says "dark-first", and `Layout.vue` defaults to `light`.
7. **Doc drift.** `site/guide/design-language.md` still describes `Geist Fallback` metrics under an Inter type section.

## 1. Design decisions

The levers that make a site feel expensive are the ones the rules already allow. Glows, springs, parallax and gradient washes are excluded by `AGENTS.md`, so none of them appear here.

| # | Decision | Why |
| --- | --- | --- |
| D1 | **The real product, current and full.** Every product image is captured from the running app with `scripts/demo.mjs` data, at 1440×900 and 2× density, in both themes. The theme shown follows the reader's theme. | A real, populated screen is the strongest proof a developer tool has. An empty screen is the cheapest-looking thing on the site today. |
| D2 | **The hero is the app's status band.** The decision card becomes a site port of `Hero` (`packages/ui/src/components/Kit/Kit.tsx:55`): mark, verdict word in `font-display`, one reason, the numbers, one action. The headline is set in `font-display` at the display step. | The product's own argument, in the product's own shape. |
| D3 | **Light comes from the shell glow, behind the hero only.** `--lupin-gradient-shell` sits behind the hero. Panels stay solid. | This is the app's rule: light in the room, evidence on solid panels. |
| D4 | **The nav bar is the one translucent layer.** It uses the material's tokens (`--lupin-translucent-opacity`, `--lupin-translucent-blur`), opaque first, with the filter inside `@supports`. Task 3 extends the one-place guard to admit exactly this selector. | The app's chrome is glass, so the site's chrome should be too. The guard change is deliberate and reviewed, never a loophole. |
| D5 | **Motion: the expressive tier, once per section.** `animate-reveal` (≤300ms, 8–12px rise) on the hero, and on each section the first time it enters the viewport. Everything else uses the 150ms/4px arrival. Reduced motion collapses all of it. | The tier exists and is tested but has no consumer. A marketing page is the place it was made for. |
| D6 | **Five sections, unchanged as a limit.** Hero → Product (three real scenes) → How it works + three commands → Honest by design → Closing. `site-home.test.mjs` already caps the page at five. | Restraint is the premium signal. The cap stays. |
| D7 | **No invented proof.** No testimonials, logos, star counts or user numbers. Any count on the page is read from a machine source, as site-doctor check 2 requires. "Honest by design" links `/guide/not-covered`. | Tone-of-voice rule. Fake proof is the fastest way to look like a template. |
| D8 | **One home for all 20 locales** (my call). English copy is the fallback for any untranslated string, and the existing locale banner stays. | The `/he/` page shows that two homes drift. |
| D9 | **The theme default is `system`** (my call). | It resolves finding 6 without picking a side. |

**Non-goals:** a blog, a pricing page, a CMS, analytics, new fonts, a new colour, any new dependency, translating the guides.
**Anti-goals** (failure even if it ships): any literal colour; any spring or overshoot; a screenshot older than the app it shows; an `h1` count other than one; a horizontal scroll at 375px; a broken `he` or `ar` layout.

## Global Constraints

- Colour is a token. No hex or colour function in any site stylesheet (`pnpm site:doctor` check 8).
- `backdrop-filter` is written only through the material. D4 is the one admitted site selector, and Task 3 owns the guard change.
- Arrivals ≤150ms with a 4px rise. Reveal ≤300ms with an 8–12px rise. Every duration is a `--lupin-duration-*` token. No spring.
- Logical properties only (`margin-inline-start`, `inset-inline-end`, `text-align: start`) in all site CSS. The site must read correctly in `he` and `ar`.
- One `h1` per page and no skipped heading level (site-doctor check 6).
- Every image has written alt text (`site-home.test.mjs`).
- The page lead stays under twenty words. No step paragraph runs past twelve words (existing tests).
- No new dependency. Playwright, VitePress and Vue are already in the lockfile.
- Red-first: write each test, watch it fail on the current tree, then fix.

## Review Focus

1. **The localized homes in RTL** (`he`, `ar`): the status band, the arrows (`→` must mirror) and the shot frames must flip. Task 6 adds a Playwright check over `/he/` and `/ar/` asserting `dir="rtl"` and no element overflowing the inline-end edge.
2. **Narrow phones (375px):** the long `lupin test …` command must scroll inside its own code block, never the page. Task 7 asserts `scrollWidth === clientWidth` on `<html>` at 375px.
3. **Reduced motion and reduced transparency:** no reveal runs, and the nav bar turns opaque. Task 3 and Task 5 each test their half.
4. **A shot and the theme disagreeing:** a dark-theme reader must never see a light screenshot. Task 4 tests the `<picture>` sources against `data-theme`.
5. **The LCP image:** the hero shot must not be lazy and must carry width and height. Task 7 measures LCP on the built site.

---

## Wave A — Make it ship again (about 30 minutes)

### Task 1: The build break

**Files:**
- Modify: `site/guide/not-covered.md:3` (already quoted in the working tree)

- [ ] **Step 1:** Run `pnpm --filter @lupin/docs build`. Expected: the build passes (before the fix, `YAMLException … line 3, column 33`).
- [ ] **Step 2:** Run `pnpm site:doctor`. Expected: no `FAIL`. Record any `GAP` in this plan's §0.
- [ ] **Step 3:** Commit: `fix(site): quote the not-covered description so the site builds`.

### Task 2: Doc drift and the theme default

**Files:**
- Modify: `site/guide/design-language.md` (the fallback paragraph: Geist → Inter, with the metrics `fonts.css` actually declares)
- Modify: `site/.vitepress/theme/Layout.vue` (default `'system'`, D9)
- Modify: `site/.vitepress/theme/custom.css` (the "dark-first" comment says "follows the system")
- Test: `site/tests/site-brand.test.mjs`

- [ ] **Step 1:** Add the test `the site theme defaults to the system preference`. It reads `Layout.vue` and asserts the fallback in `apply(saved === … ? saved : 'system', false)`. Run `node --test site/tests/site-brand.test.mjs`. Expected: FAIL.
- [ ] **Step 2:** Change the default and the two comments. Run the test again. Expected: PASS.
- [ ] **Step 3:** Commit: `fix(site): follow the system theme, and drop the stale Geist fallback text`.

## Wave B — The material and the type (about half a day)

### Task 3: The translucent nav bar, admitted by the guard

**Files:**
- Modify: `site/.vitepress/theme/lupin.css` (one rule for `.VPNavBar`: raised plane first, then `@supports (backdrop-filter: blur(1px))` with `color-mix(in oklab, var(--lupin-surface-raised) var(--lupin-translucent-opacity), transparent)` and `blur(var(--lupin-translucent-blur)) saturate(180%)`; opaque under `prefers-reduced-transparency`, `prefers-contrast: more` and `forced-colors`)
- Modify: `scripts/site-doctor.mjs` (check 8 gains a rule: `backdrop-filter` appears in the site stylesheets only under the selector `.VPNavBar`, only inside `@supports`, and only with the two tokens)
- Test: `scripts/lib/site-doctor-dom.test.mjs` (the doctor's existing suite; add a `describe` for check 8's filter rule)

- [ ] **Step 1:** Write two tests. `a backdrop-filter outside .VPNavBar fails check 8` uses a fixture stylesheet with the filter on `.lupin-hero`. `a literal blur radius fails check 8` uses `blur(20px)`. Run the doctor's tests. Expected: FAIL, because check 8 does not look at filters yet.
- [ ] **Step 2:** Implement the check. Run again. Expected: PASS.
- [ ] **Step 3:** Add the nav rule. Run `pnpm site:doctor`. Expected: check 8 PASS.
- [ ] **Step 4:** Add a line to the "One translucent material" section of `site/guide/design-language.md` naming the site's nav bar as the ninth admitted surface.
- [ ] **Step 5:** Commit: `feat(site): the nav bar is the material, and check 8 admits exactly it`.

### Task 4: Type — Inter Display and the reading measure

**Files:**
- Modify: `site/.vitepress/theme/lupin.css` (home `h1` and `h2`, and the doc `h1`: `font-family: var(--lupin-font-display)`, with the theme's display-step tracking and weight tokens; `.vp-doc` prose `max-inline-size: 68ch`; tables `font-variant-numeric: tabular-nums`)
- Modify: `site/.vitepress/theme/StartHere.vue:168` (drop `text-transform: uppercase`)
- Modify: `site/.vitepress/theme/PageJourney.vue` (the kicker becomes sentence case, no mono and no letter-spacing; the journey title is removed when it equals the page `h1`)
- Test: `site/tests/site-brand.test.mjs`

- [ ] **Step 1:** Add the tests `headings use the display face`, which asserts `var(--lupin-font-display)` on the hero and doc `h1` selectors, and `no uppercase transform in the site theme`, which asserts no `text-transform: uppercase` in any theme `.css` or `.vue`. Run. Expected: FAIL on both.
- [ ] **Step 2:** Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit: `feat(site): headings in Inter Display, prose at a reading measure`.

## Wave C — The real product (about a day)

### Task 5: Reproducible product shots

**Files:**
- Create: `tests/e2e/site-shots/capture.spec.ts` (a Playwright project `site-shots`, off by default like `rendering-budget`)
- Modify: `playwright.config.ts` (the project, excluded from `test:e2e`)
- Create: `site/public/shots/manifest.json` (`{ "appCommit": string, "capturedAt": string, "shots": [{ "id": "verdict" | "attention" | "health", "route": string, "themes": ["light","dark"] }] }`)
- Create: `site/public/shots/{verdict,attention,health}-{light,dark}.png` (2880×1800, `deviceScaleFactor: 2`, viewport 1440×900)
- Modify: `package.json` (`"site:shots": "playwright test --project=site-shots"`)
- Modify: `scripts/gate-tooling.json` (`site:shots` tier `never-in-ci`, tool `playwright`: it needs a running, seeded stack)
- Test: `site/tests/site-shots.test.mjs`

**Interfaces:**
- Produces: `site/public/shots/manifest.json`. Task 6 reads `shots[].id`, and an image path is always `/shots/${id}-${theme}.png`.

The three scenes (D1) are `/dashboard/now` (the verdict and what needs you), `/dashboard/runs` (the attention list), and the Health overview (`/dashboard`, the `health` group in `apps/web/src/route-manifest.ts:30`). Each is captured after `node scripts/demo.mjs` against a local stack, with the `data-theme` attribute set before navigation (the app's own boot script reads it).

- [ ] **Step 1:** Write `site-shots.test.mjs`. It asserts that every manifest shot exists in both themes, is 2880×1800 (read from the PNG header), weighs at most 400 KB, and that the manifest has no shot without a file and no file without a shot. Run. Expected: FAIL (no manifest).
- [ ] **Step 2:** Write the spec. Run `pnpm dev` and `node scripts/demo.mjs`, then `pnpm site:shots`. Expected: six PNGs and a manifest with the current `git rev-parse HEAD`.
- [ ] **Step 3:** Look at all six. Reject a capture that shows a loading state, an empty panel or a toast. Run the test. Expected: PASS.
- [ ] **Step 4:** Run `node --test scripts/lib/gate-tooling.test.mjs`. Expected: PASS with the new tier row.
- [ ] **Step 5:** Commit: `feat(site): product shots captured from the seeded app, with a manifest`.

## Wave D — The home (about two days)

### Task 6: One home, five sections, every locale

**Files:**
- Rewrite: `site/.vitepress/theme/Home.vue` (takes `copy: HomeCopy` as a prop)
- Create: `site/.vitepress/theme/home-copy.ts` (`export interface HomeCopy { kicker; title; titleAccent; lead; primary; secondary; scenes: { id: 'verdict' | 'attention' | 'health'; title; line; alt }[]; steps; commandsTitle; honestTitle; honestLine; closingTitle; closingAccent }`, and `export function homeCopy(lang: string): HomeCopy`, which merges the locale's partial copy over English)
- Create: `site/.vitepress/theme/StatusBand.vue` (the site port of `Hero`: props `verdict: 'go' | 'caution' | 'no-go'`, `word`, `reason`, `facts: { label: string; value: string }[]`, and an action slot)
- Create: `site/.vitepress/theme/ProductShot.vue` (props `id`, `alt`, `priority: boolean`; a `<picture>` with a `(prefers-color-scheme: dark)` source plus a `data-theme` override; the frame is a 1px `--lupin-border` panel at the panel radius, with no fake window bar)
- Delete: `site/.vitepress/theme/LocalizedHome.vue`
- Modify: `site/.vitepress/theme/Layout.vue` (`<Home :copy="homeCopy(lang)" />` for every locale)
- Modify: `site/.vitepress/locales.ts` (each locale's existing `title`, `description`, `start` and `docs` strings feed `homeCopy` rather than a second template)
- Modify: `site/tests/site-home.test.mjs`

Section content (D6, copy in the tone-of-voice rules):

1. **Hero.** Kicker, `font-display` headline, a lead of at most 20 words, one primary button and one secondary. On the end side sits the `StatusBand`: "Release 2.4.0", No-go, one reason, the facts row. The shell glow is behind the hero only (D3), with `animate-reveal` (D5).
2. **Product.** Three scenes, alternating sides from `lg` up and stacked below it. Each is a `ProductShot` beside a title and one line. The first shot has `priority`; the others are lazy.
3. **How it works + start.** The three stages, then the three commands, each with a copy button (`navigator.clipboard`, announced through an `aria-live="polite"` region).
4. **Honest by design.** One sentence and a link to `/guide/not-covered` and `/pages/capabilities` (D7).
5. **Closing.** The existing "Free. Forever." with one primary button.

- [ ] **Step 1:** Update `site-home.test.mjs` first. `the showcase shows the focus view and the insights` becomes `the product section shows the three manifest scenes`. Add `every locale renders the same Home component` (no `LocalizedHome.vue` file; `Layout.vue` passes `homeCopy(lang)`), `homeCopy falls back to English for a missing string`, `exactly one primary button per home`, and `the hero headline uses the display face`. Keep the five-section and twenty-word tests unchanged. Run. Expected: the new tests FAIL.
- [ ] **Step 2:** Build `StatusBand.vue` and `ProductShot.vue`. All colour comes through `var(--lupin-*)`, and all spacing uses logical properties.
- [ ] **Step 3:** Rewrite `Home.vue` over `HomeCopy`, write `home-copy.ts`, and delete `LocalizedHome.vue`.
- [ ] **Step 4:** Run `node --test site/tests/` and `pnpm site:doctor`. Expected: PASS, with no check 8 failure.
- [ ] **Step 5:** Add a Playwright check (`tests/e2e/site/home.spec.ts`, against `vitepress preview` on port 5180). It covers `/` and `/he/` at 375, 768 and 1440 in both themes, and asserts one `h1`, no horizontal overflow, `dir="rtl"` on `/he/` and `/ar/`, and no `img` with `naturalWidth === 0`. Run it. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(site): one home for every locale, in the status-band design`.

### Task 7: Section reveal

**Files:**
- Create: `site/.vitepress/theme/reveal.ts` (`export function revealOnce(root: HTMLElement): () => void`. An `IntersectionObserver` sets `data-revealed` once per `[data-reveal]` section and is a no-op under `prefers-reduced-motion: reduce`.)
- Modify: `site/.vitepress/theme/lupin.css` (`[data-reveal]:not([data-revealed])` starts hidden only when `html.js-reveal` is set, so the page is never blank without JavaScript; `[data-revealed]` runs `var(--animate-reveal)`)
- Modify: `site/tests/site-home.test.mjs` (the existing motion test gains: the reveal uses `--animate-reveal`, no literal duration, and a reduced-motion block)

- [ ] **Step 1:** Extend the motion test. Run. Expected: FAIL.
- [ ] **Step 2:** Implement. Run. Expected: PASS. Then run `pnpm --filter @lupin/ui test -- motion`. Expected: PASS, with the tokens untouched.
- [ ] **Step 3:** Commit: `feat(site): each home section reveals once, on the expressive tier`.

## Wave E — Docs pages and the share card (about half a day)

### Task 8: The guide shell

**Files:**
- Modify: `site/.vitepress/theme/lupin.css` (sidebar: active item in the accent with a 2px inline-start mark, group titles in sentence case at `--lupin-fg-muted`; code blocks on `--lupin-surface-sunken` with a 1px border and a copy button in the VitePress default position; callouts use the status tokens at the 10% tint the app's `Alert` uses)
- Test: `tests/e2e/site/guide.spec.ts`

- [ ] **Step 1:** Write the spec over `/guide/first-verdict` and `/he/` guide pages at 1440 and 375. It asserts the active sidebar item's computed colour equals `--lupin-accent`, the prose max width is ≤ 68ch in pixels, and there is no horizontal overflow. Run. Expected: FAIL on the measure.
- [ ] **Step 2:** Implement. Run. Expected: PASS.
- [ ] **Step 3:** Commit: `feat(site): the guide shell in the app's design`.

### Task 9: The share card

**Files:**
- Modify: `site/.vitepress/og/og-image.html` (the status band and the display headline, over the shell glow)
- Regenerate: `site/public/og-image.png` with `node site/.vitepress/og/render.mjs`

- [ ] **Step 1:** Render, open the PNG, and check the text is legible at 600×315.
- [ ] **Step 2:** Commit: `feat(site): the share card in the new design`.

## Wave F — Prove it (about half a day)

### Task 10: Accessibility, performance and the final read

- [ ] **Step 1:** Run axe (`@axe-core/playwright`, already a root dev dependency) inside `home.spec.ts` and `guide.spec.ts`. Expected: zero violations in both themes and on `/he/`.
- [ ] **Step 2:** Measure LCP and CLS on the built home under `vitepress preview` with the existing `rendering-budget` helpers. Record the numbers in `tests/performance/` as **measured, not gated** (the same phase-one rule `test:render` followed). Target LCP < 1.8s and CLS < 0.02 on the reference host.
- [ ] **Step 3:** Run `pnpm --filter @lupin/docs build`, `pnpm site:doctor`, `node --test site/tests/` and `pnpm lint`. Expected: all green and no `GAP` that existed before this plan.
- [ ] **Step 4:** Screenshot `/`, `/he/` and `/guide/first-verdict` at 375 and 1440 in both themes. Put them in the PR description. A person reviews them; a pixel diff does not, because site-doctor excludes visual checks by design.
- [ ] **Step 5:** Add a CHANGELOG line and commit: `docs(site): the redesign, measured`.

---

## Self-review

- **Coverage:** findings 1–7 map to Tasks 1, 5+6, 6, 3+4+6, 4, 2 and 2. Decisions D1–D9 map to Tasks 5, 6, 6, 3, 7, 6, 6, 6 and 2.
- **Gate changes made on purpose:** check 8 learns `backdrop-filter` (Task 3); `site-home.test.mjs` replaces its two-screenshot assertion with the manifest (Task 6). No floor or limit is lowered: the five-section cap, the twenty-word lead and the twelve-word steps stay.
- **Open for the builder:** the copy wording inside the stated word limits.
