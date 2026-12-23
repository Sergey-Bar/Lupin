import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { builtInColorNames, colors, ramps, semanticColorTokens } from './colors.js';
import { motion as motionTokens } from './motion.js';

/** The two surviving token groups, as the barrel no longer assembles them. */
const tokens = { colors, motion: motionTokens };

const here = path.dirname(fileURLToPath(import.meta.url));
const themeCss = readFileSync(path.join(here, 'theme.css'), 'utf8');

/** `--color-<name>:` declarations inside the `@theme inline` block. */
function declaredColorNames(css: string): Set<string> {
  const names = new Set<string>();
  for (const match of css.matchAll(/--color-([a-z0-9-]+)\s*:/g)) {
    const name = match[1];
    if (name !== undefined) names.add(name);
  }
  return names;
}

/** `--lupin-*` variables defined in a theme block. */
function definedVariableNames(css: string): Set<string> {
  const names = new Set<string>();
  for (const match of css.matchAll(/(--lupin-[a-z0-9-]+)\s*:/g)) {
    const name = match[1];
    if (name !== undefined) names.add(name);
  }
  return names;
}

/**
 * A declared colour as 8-bit sRGB channels: `#rrggbb`, or an opaque `oklch(L% C H)`.
 *
 * The palette is declared in OKLCH since 4.0.0, because that is the space its decisions
 * are made in — a hue, a chroma, a lightness — and a hex literal hides all three. The
 * contrast arithmetic below is WCAG's, which is defined on sRGB, so the literal is
 * converted the way a browser converts it (OKLab → linear sRGB → gamma, clamped) and
 * rounded to the 8-bit value it renders as.
 */
function hexChannels(colour: string): [number, number, number] {
  const declared = /^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/i.exec(colour.trim());
  if (declared) {
    const [lightness, chroma, hue] = [
      Number(declared[1]) / 100,
      Number(declared[2]),
      Number(declared[3]),
    ];
    const a = chroma * Math.cos((hue * Math.PI) / 180);
    const b = chroma * Math.sin((hue * Math.PI) / 180);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const linear = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    return linear.map((channel) => {
      const clamped = Math.min(1, Math.max(0, channel));
      const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
      return Math.round(encoded * 255);
    }) as [number, number, number];
  }
  const hex = colour;
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((character) => character + character)
          .join('')
      : value;
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(...hexChannels(foreground));
  const b = relativeLuminance(...hexChannels(background));
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * A contrast assertion with the number in the message.
 *
 * `expect(ratio).toBeGreaterThanOrEqual(minimum)` reports `expected 4.47 to be >=
 * 4.50`, which is true and useless: it does not say which token, on which surface, in
 * which theme, or what was being read. Every contrast case in this file reports all
 * four, because a failure here is a colour decision being revisited and the reader
 * needs to know which one.
 *
 * Exported rather than inlined so the message shape is identical everywhere — a
 * failure message that differs between two cases is a failure message somebody has to
 * decode twice.
 */
function expectAtLeast(ratio: number, minimum: number, what: string): void {
  expect(
    ratio,
    `${what} is ${ratio.toFixed(2)}:1, and owes ${minimum.toFixed(2)}:1`,
  ).toBeGreaterThanOrEqual(minimum);
}

/**
 * APCA lightness contrast (Lc), APCA-W3 0.0.98G-4g — the model WCAG 3 drafts adopt.
 *
 * WCAG 2's ratio is symmetric and over-rates dark-on-dark: a violet link on a near-black
 * panel clears 4.5:1 while reading noticeably dimmer than the same ratio on white. APCA is
 * polarity-aware, so the dark theme is held to what a reader sees rather than to a number
 * that flatters it. Both are asserted; neither replaces the other, because WCAG 2 is
 * still the conformance target and APCA is the perceptual check behind it.
 *
 * Returns a signed Lc: positive for dark text on light, negative for light on dark.
 */
function apcaContrast(text: string, background: string): number {
  const screenLuminance = (value: string): number => {
    const [r, g, b] = hexChannels(value).map((channel) => (channel / 255) ** 2.4) as [
      number,
      number,
      number,
    ];
    const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
    return y > 0.022 ? y : y + (0.022 - y) ** 1.414;
  };
  const textY = screenLuminance(text);
  const backgroundY = screenLuminance(background);
  if (Math.abs(backgroundY - textY) < 0.0005) return 0;
  if (backgroundY > textY) {
    const contrast = (backgroundY ** 0.56 - textY ** 0.57) * 1.14;
    return contrast < 0.1 ? 0 : (contrast - 0.027) * 100;
  }
  const contrast = (backgroundY ** 0.65 - textY ** 0.62) * 1.14;
  return contrast > -0.1 ? 0 : (contrast + 0.027) * 100;
}

/** `#rrggbb` → linear-light sRGB, for the OKLab conversion below. */
function linearChannels(hex: string): [number, number, number] {
  return hexChannels(hex).map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
}

/**
 * OKLCH for a hex value — the space the palette's decisions are stated in.
 *
 * **Why hue needs OKLab and not HSL.** HSL hue is not perceptually uniform, and
 * the failure is specific: a saturated green and a saturated amber at "the same"
 * HSL lightness are nowhere near the same HSL lightness, so a ramp tuned by eye in
 * HSL drifts in lightness as the hue turns. OKLab's `a`/`b` axes are equal-
 * perceived-difference, so a hue rotation at constant `L` and `C` is a hue
 * rotation on screen. The conversion is Björn Ottosson's, which is the one
 * CSS Color 4 specifies.
 *
 * This is a *measurement* helper, not a second palette: nothing here is written
 * into `theme.css`. It exists so the "hues are hue-distinct" claim can be
 * asserted instead of described — see the `the hues are the ones the decision
 * names` block, which is the assertion a contrast ratio cannot make.
 */
function oklch(hex: string): { lightness: number; chroma: number; hue: number } {
  const [r, g, b] = linearChannels(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const blue = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = ((Math.atan2(blue, a) * 180) / Math.PI + 360) % 360;
  return { lightness, chroma: Math.hypot(a, blue), hue };
}

/**
 * The colour `foreground` at `alpha` opacity over `background`, as `#rrggbb`.
 *
 * `Alert` and `Toast` use `bg-success/10`, which the browser composites in
 * sRGB — not gamma-correctly — so this is the sRGB blend, not a luminance
 * average. Measuring the tint is the difference between testing what ships and
 * testing a colour nobody renders.
 */
function blend(foreground: string, background: string, alpha: number): string {
  const [fr, fg, fb] = hexChannels(foreground);
  const [br, bg, bb] = hexChannels(background);
  const mix = (f: number, b: number) => Math.round(f * alpha + b * (1 - alpha));
  return `#${[mix(fr, br), mix(fg, bg), mix(fb, bb)]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * The declaration block for a selector.
 *
 * Whitespace- and quote-insensitive on the selector, because the stylesheet is
 * run through Prettier, which collapsed `:root,\n[data-theme="dark"]` onto two
 * lines with single quotes. Matching the exact source text made this test fail
 * on a formatting change rather than on a token change.
 */
function themeBlock(selector: string): string {
  const normalized = (text: string): string =>
    text.replace(/["']/g, '').replace(/\s+/g, ' ').trim();
  const wanted = normalized(selector);
  for (const match of themeCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [, selectors, body] = match;
    if (selectors === undefined || body === undefined) continue;
    const each = selectors
      .split(',')
      .map((part) => normalized(part))
      .filter(Boolean);
    if (
      each.every((part) =>
        wanted
          .split(',')
          .map((part2) => normalized(part2))
          .includes(part),
      )
    ) {
      return body;
    }
  }
  throw new Error(`theme.css is missing a block for ${selector}`);
}

function variableValue(selector: string, variable: string): string {
  const match = new RegExp(`${variable}\\s*:\\s*([^;]+);`).exec(themeBlock(selector));
  if (!match?.[1]) throw new Error(`theme.css does not define ${variable} in ${selector}`);
  return match[1].trim();
}

/** The two theme blocks, matched by role rather than by exact source text. */
const DARK_SELECTOR = ':root,[data-theme="dark"]';
const LIGHT_SELECTOR = '[data-theme="light"]';
const BOTH_SELECTORS = [DARK_SELECTOR, LIGHT_SELECTOR];

const normalise = (text: string): string => text.replace(/["']/g, '').replace(/\s+/g, ' ').trim();

/** The index of the `}` that closes the `{` at `open`, or -1 when it never closes. */
function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let cursor = open; cursor < text.length; cursor += 1) {
    if (text[cursor] === '{') depth += 1;
    else if (text[cursor] === '}') {
      depth -= 1;
      if (depth === 0) return cursor;
    }
  }
  return -1;
}
/**
 * Every `@theme` block in the stylesheet, concatenated, with comments removed.
 *
 * `@theme` and `@theme inline` are both read, and the two are told apart at the point
 * of use rather than here — `theme.css` puts the per-theme `color-mix` fills in an
 * `inline` block because they have to resolve against the theme in force, and a helper
 * that lost that distinction would let a literal into the block meant for references.
 *
 * **Comments are stripped before the at-rules are located**, because this stylesheet's
 * comments mention `@theme` by name several times: the elevation block's own header
 * says "This is a `@theme` block rather than `@theme inline`", and an `indexOf` that
 * did not strip comments would start a block at that sentence and pair it with the next
 * `{` in the file. The symptom is a scale that reads as absent while it is right there.
 *
 * Brace-matched rather than regex-matched, because the blocks contain nested rules and
 * a regex would stop at the first `}` and pass.
 */
function themeBlocks(): string {
  const declarationsOnly = themeCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const bodies: string[] = [];
  let index = 0;
  for (;;) {
    const start = declarationsOnly.indexOf('@theme', index);
    if (start === -1) break;
    const open = declarationsOnly.indexOf('{', start);
    if (open === -1) break;
    const closed = closingBrace(declarationsOnly, open);
    if (closed === -1) break;
    bodies.push(declarationsOnly.slice(open + 1, closed));
    index = closed + 1;
  }
  return bodies.join('\n');
}

/** The `@theme` declarations whose name starts with `prefix`, name → value. */
function themeScale(prefix: string): Map<string, string> {
  const declared = new Map<string, string>();
  for (const body of themeBlocks().split('\n')) {
    const match = new RegExp(
      `^\\s*(${prefix.replace(/-/g, '\\-')}[a-z0-9-]+)\\s*:\\s*(.+?);?\\s*$`,
    ).exec(body);
    if (match?.[1] === undefined || match[2] === undefined) continue;
    // Modifiers stay in the map. `--text-xs--line-height` is a line-height rather than a
    // size, and a size lookup is an exact `get('--text-xs')`, so the extra key cannot be
    // mistaken for one.
    //
    // Filtering it out with `includes('--')` was the first attempt and it removed *every*
    // declaration in the stylesheet, because a custom property opens with `--`. The scale
    // then read as "theme.css declares nothing" from every call site at once, which is a
    // misleading failure rather than a merely wrong one.
    declared.set(match[1], match[2].trim());
  }
  return declared;
}

/** One declaration by exact name, wherever in the `@theme` blocks it sits. */
function themeValue(variable: string): string | undefined {
  const escaped = variable.replace(/-/g, '\\-');
  for (const line of themeBlocks().split('\n')) {
    const match = new RegExp(`^\\s*${escaped}\\s*:\\s*(.+?);?\\s*$`).exec(line);
    if (match?.[1] !== undefined) return match[1].trim();
  }
  return undefined;
}

/** A `rem` declaration as rem. Throws on anything else, because a typo is not a value. */
function rem(variable: string, scales: Map<string, string>): number {
  const raw = scales.get(variable);
  if (raw === undefined) throw new Error(`theme.css does not declare ${variable}`);
  const match = /^(-?[\d.]+)rem$/.exec(raw);
  if (match?.[1] === undefined) {
    throw new Error(`${variable} is "${raw}", which is not a rem length`);
  }
  return Number(match[1]);
}

/**
 * The order of a named scale, largest name last.
 *
 * Written out rather than derived, because the names are a *sequence* and a test that
 * sorted them would be testing its own comparator. `xs` and `sm` come first for the
 * reason given in the stylesheet: a dense console's caption and UI sizes sit below the
 * ladder's base step and are floored at 12px.
 */
const TYPE_STEPS = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'] as const;

const LEADING_STEPS = ['none', 'tight', 'snug', 'normal', 'relaxed', 'loose'] as const;
const TRACKING_STEPS = ['tighter', 'tight', 'normal', 'wide', 'wider', 'widest'] as const;
const RADIUS_STEPS = ['none', 'sm', 'md', 'lg', 'xl', '2xl', 'full'] as const;
const Z_INDEX_STEPS = ['base', 'chrome', 'overlay', 'popover', 'modal', 'toast'] as const;

/** Every `.ts` module in this directory, as `{ name, body }`. */
function tokenSourceFiles(): Array<{ name: string; body: string }> {
  return readdirSync(here, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'),
    )
    .map((entry) => ({
      name: entry.name,
      body: readFileSync(path.join(here, entry.name), 'utf8'),
    }));
}

/**
 * Every application source file that is not a test, as `{ name, body }`.
 *
 * Reached across the workspace rather than inside `packages/ui`, because the claim the wash
 * exclusion makes is about where a *product* component puts it and `AppShell` is the only
 * class that may. Walking the tree rather than importing it keeps this a source-level rule,
 * which is the level at which "one place puts the background" is even a question.
 */
function webSourceFiles(): Array<{ name: string; body: string }> {
  // Four levels, not three: `here` is `packages/ui/src/tokens`, so `../../..` is
  // `packages/` — which has no `apps/` under it, so the walk found nothing and every
  // assertion below it passed vacuously. A gate that measures nothing is the shape this
  // file's own header complains about, and it is the reason the control arm exists.
  const root = path.resolve(here, '../../../..');
  const collected: Array<{ name: string; body: string }> = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name) || entry.name.includes('.test.')) continue;
      collected.push({
        name: path.relative(root, full).replace(/\\/g, '/'),
        body: readFileSync(full, 'utf8'),
      });
    }
  };
  for (const app of ['apps/web/src', 'packages/ui/src']) {
    const full = path.join(root, app);
    if (existsSync(full)) walk(full);
  }
  return collected;
}

/**
 * The non-colour scales, read from the stylesheet that ships them.
 *
 * **This block is the wave's whole point.** `typography.ts`, `spacing.ts`, `radii.ts`,
 * `shadows.ts` and `z-index.ts` existed, were asserted by a test, and rendered nothing:
 * the only importer was `tailwindPreset`, and `tailwindPreset` had no importer at all.
 * So `text-3xl` — the product's `h1` — compiled against whatever Tailwind ships by
 * default, and `shadows.ts` was a second copy of Tailwind's default shadow scale
 * standing beside `theme.css`'s three measured elevation steps. The assertions below
 * read the stylesheet instead, which is what makes every later wave checkable: a
 * heading's size, a panel's radius and a modal's stacking order are now properties a
 * test can contradict rather than preferences a reviewer has to hold in their head.
 */
describe('the scales the product renders from', () => {
  const text = themeScale('--text-');
  const leading = themeScale('--leading-');
  const tracking = themeScale('--tracking-');
  const radius = themeScale('--radius-');
  const zIndex = themeScale('--z-index-');

  /**
   * Design language v3: a named scale, set the way Apple's text styles are, rather than a
   * geometric ladder. Each size is a decision a reviewer reads (12 caption, 13 secondary,
   * 15 body, 17 emphasis, 22 section, 28 page title, 40 the one large number), and this table
   * is the authority for it: a size retuned here without the test is a failing assertion.
   */
  const V3_SCALE_PX: ReadonlyArray<readonly [string, number]> = [
    ['xs', 12],
    ['sm', 13],
    ['base', 15],
    ['lg', 17],
    ['xl', 22],
    ['2xl', 28],
    ['3xl', 34],
    ['4xl', 40],
    ['5xl', 48],
  ];

  it.each(V3_SCALE_PX)('sets --text-%s to %ipx, as the v3 scale names it', (step, px) => {
    expect(rem(`--text-${step}`, text) * 16).toBeCloseTo(px, 2);
  });

  it('orders every size, and floors the two sub-base steps at 12px', () => {
    const sizes = TYPE_STEPS.map((step) => ({ step, size: rem(`--text-${step}`, text) }));
    for (const [index, entry] of sizes.entries()) {
      const next = sizes[index + 1];
      expect(
        next === undefined || entry.size < next.size,
        `--text-${entry.step} (${String(entry.size)}rem) is not smaller than ` +
          `${next === undefined ? 'nothing' : `--text-${next.step} (${String(next.size)}rem)`}`,
      ).toBe(true);
    }
    // 12px, not 11: `xs` is a caption size and a helper-text size, and it is also the
    // floor for anything that has to survive iOS Safari's 16px input zoom rule and the
    // "rarely below 12px" guidance. `sm` is 14px — the dense-console UI size — and is
    // why the product uses it 94 times.
    for (const step of ['xs', 'sm']) {
      const px = rem(`--text-${step}`, text) * 16;
      expect(px, `--text-${step} is ${String(px)}px`).toBeGreaterThanOrEqual(12);
      expect(
        px,
        `--text-${step} is ${String(px)}px, which is body size wearing a caption's name`,
      ).toBeLessThan(16);
    }
  });

  it('gives every size a line-height, and keeps the text end at or above 1.4', () => {
    // 1.4 is the floor from the typography checklist: anything that wraps to three or
    // more lines needs it, even in a height-constrained row. `text-xs` and `text-sm`
    // carry 149 uses between them in this product — helper text, run ids, timestamps,
    // captions — and most of it wraps.
    for (const step of TYPE_STEPS) {
      const value = text.get(`--text-${step}--line-height`);
      expect(value, `--text-${step} has no declared line-height`).toBeDefined();
    }
    for (const step of TYPE_STEPS) {
      const lineHeight = Number(text.get(`--text-${step}--line-height`));
      if (rem(`--text-${step}`, text) <= rem('--text-lg', text)) {
        expect(
          lineHeight,
          `--text-${step} sits at ${String(lineHeight)}, under the 1.4 that three wrapped ` +
            'lines need',
        ).toBeGreaterThanOrEqual(1.4);
      }
    }
  });

  it('tightens headings and declares the standalone leading scale in order', () => {
    // Two claims, one block. The named scale exists because `leading-*` is what
    // components write, and a component writing an arbitrary `leading-[1.05]` is
    // writing a value the stylesheet does not own.
    for (const step of TYPE_STEPS) {
      const lineHeight = Number(text.get(`--text-${step}--line-height`));
      if (rem(`--text-${step}`, text) >= rem('--text-3xl', text)) {
        expect(
          lineHeight,
          `--text-${step} is a display size and sits at ${String(lineHeight)}, where a ` +
            'wrapped heading collides its own second line',
        ).toBeLessThanOrEqual(1.2);
      }
    }
    const values = LEADING_STEPS.map((step) => Number(leading.get(`--leading-${step}`)));
    for (const value of values) expect(Number.isFinite(value)).toBe(true);
    for (const [index, value] of values.entries()) {
      const next = values[index + 1];
      if (next === undefined) continue;
      expect(
        value,
        `--leading-${LEADING_STEPS[index]} (${String(value)}) is not below ` +
          `--leading-${LEADING_STEPS[index + 1]} (${String(next)})`,
      ).toBeLessThan(next);
    }
  });

  it('declares a letter-spacing scale that closes up large and opens up small', () => {
    // The sign is the rule, not the magnitude: a display size at positive tracking
    // reads loose and a 12px uppercase label at negative tracking reads crowded. So
    // `normal` is the hinge and the assertion is on the sides of it.
    const values = TRACKING_STEPS.map((step) => {
      const raw = tracking.get(`--tracking-${step}`);
      expect(raw, `theme.css does not declare --tracking-${step}`).toBeDefined();
      const match = /^(-?[\d.]+)em$/.exec(raw ?? '');
      if (match?.[1] === undefined) {
        throw new Error(`--tracking-${step} is "${String(raw)}", which is not an em length`);
      }
      return { step, em: Number(match[1]) };
    });
    for (const [index, entry] of values.entries()) {
      const next = values[index + 1];
      if (next === undefined) continue;
      expect(
        entry.em,
        `--tracking-${entry.step} (${String(entry.em)}em) is not below ` +
          `--tracking-${next.step} (${String(next.em)}em)`,
      ).toBeLessThan(next.em);
    }
    for (const entry of values) {
      if (entry.step === 'tighter' || entry.step === 'tight') {
        expect(entry.em, `--tracking-${entry.step} is not negative`).toBeLessThan(0);
      }
      if (entry.step === 'wide' || entry.step === 'wider' || entry.step === 'widest') {
        expect(entry.em, `--tracking-${entry.step} is not positive`).toBeGreaterThan(0);
      }
      if (entry.step === 'normal') expect(entry.em).toBe(0);
    }
  });

  it('gives every size its own tracking, closing up as it grows, in place of an optical axis', () => {
    // Inter's `opsz` axis does this where the webfont loads; the system and fallback faces
    // do not, so the correction a display face would make for itself is made here too: each step on the ladder carries its own
    // letter-spacing, and the relation is the rule — never looser than the step below
    // it. A 48px heading at the tracking of 14px body reads as loose type set large.
    const spacing = TYPE_STEPS.map((step) => {
      const raw = text.get(`--text-${step}--letter-spacing`);
      const match = /^(-?[\d.]+)em$/.exec(raw ?? '');
      if (match?.[1] === undefined) {
        throw new Error(`--text-${step}--letter-spacing is "${String(raw)}", not an em length`);
      }
      return { step, em: Number(match[1]) };
    });
    for (const [index, entry] of spacing.entries()) {
      const next = spacing[index + 1];
      if (next === undefined) continue;
      expect(
        next.em,
        `--text-${next.step} tracks at ${String(next.em)}em, looser than --text-${entry.step} at ${String(entry.em)}em`,
      ).toBeLessThanOrEqual(entry.em);
    }
    const at = (step: string): number => spacing.find((entry) => entry.step === step)?.em ?? NaN;
    expect(at('xs'), 'a 12px caption is crowded at negative tracking').toBeGreaterThanOrEqual(0);
    expect(at('3xl'), 'a display size is not closed up').toBeLessThanOrEqual(-0.02);
  });

  it('sets the display sizes at a heading weight, and no heavier than 650', () => {
    // The weight half of the optical correction: at 24px and above a stroke at body
    // weight reads thin, and past 650 the console starts shouting. Below `2xl` the
    // weight is the component's decision (a label, a figure), so nothing is declared.
    for (const step of TYPE_STEPS) {
      const raw = text.get(`--text-${step}--font-weight`);
      if (rem(`--text-${step}`, text) < rem('--text-2xl', text)) {
        expect(raw, `--text-${step} declares a weight a component should own`).toBeUndefined();
        continue;
      }
      const weight = Number(raw);
      expect(weight, `--text-${step}--font-weight is "${String(raw)}"`).toBeGreaterThanOrEqual(550);
      expect(weight).toBeLessThanOrEqual(650);
    }
  });

  it('declares the spacing base unit, and declares it in rem', () => {
    // 0.25rem is a 4px base with the 8px rhythm living in the even multiples. A bare
    // number here is not a unit and cannot be asserted.
    const declared = themeValue('--spacing');
    expect(declared, 'theme.css does not declare --spacing').toBe('0.25rem');
  });

  it('declares the radius scale in order, and keeps the panel radius at or under 12px', () => {
    const pixels = RADIUS_STEPS.map((step) => {
      const raw = radius.get(`--radius-${step}`);
      if (raw === undefined) throw new Error(`theme.css does not declare --radius-${step}`);
      const match = /^(-?[\d.]+)(px|rem)$/.exec(raw);
      if (match?.[1] === undefined || match[2] === undefined) {
        throw new Error(`--radius-${step} is "${raw}", which is not a length`);
      }
      return { step, px: Number(match[1]) * (match[2] === 'rem' ? 16 : 1) };
    });
    for (const [index, entry] of pixels.entries()) {
      const next = pixels[index + 1];
      if (next === undefined || next.step === 'full') continue;
      expect(
        entry.px,
        `--radius-${entry.step} (${String(entry.px)}px) is not smaller than ` +
          `--radius-${next.step} (${String(next.px)}px)`,
      ).toBeLessThan(next.px);
    }
    // `xl` is the largest radius a panel uses. Past 12px a radius starts rounding the
    // data inside the panel, and rounded evidence columns are harder to compare.
    const PANEL_RADIUS_CEILING_PX = 12;
    const xl = pixels.find((entry) => entry.step === 'xl');
    expect(
      xl?.px,
      `--radius-xl (${String(xl?.px)}px) is past the panel radius ceiling of ` +
        `${String(PANEL_RADIUS_CEILING_PX)}px`,
    ).toBeLessThanOrEqual(PANEL_RADIUS_CEILING_PX);
  });

  it('names every stacking step, so no component has to know the numbers', () => {
    // `z-50` and `z-10` were in six components and neither said what it was for. The
    // numbers are not the decision; "toast above a modal" is. Both directions are
    // asserted — the scale is declared, and nothing may write a bare number.
    const values = Z_INDEX_STEPS.map((step) => {
      const raw = zIndex.get(`--z-index-${step}`);
      if (raw === undefined) throw new Error(`theme.css does not declare --z-index-${step}`);
      return { step, value: Number(raw) };
    });
    for (const value of values) expect(Number.isFinite(value.value)).toBe(true);
    for (const [index, entry] of values.entries()) {
      const next = values[index + 1];
      if (next === undefined) continue;
      expect(
        entry.value,
        `--z-index-${entry.step} (${String(entry.value)}) is not below ` +
          `--z-index-${next.step} (${String(next.value)})`,
      ).toBeLessThan(next.value);
    }
  });

  it('publishes the two families as Tailwind font utilities, not only as custom properties', () => {
    // `--lupin-font-sans` and `--lupin-font-mono` were declared in `fonts.css`
    // and read by `body`, so nothing inherited the wrong face — but `font-mono` was
    // Tailwind's *default* mono stack, which on Windows resolves to Consolas. Every
    // `font-mono` in this product — the run id, the digest, the score — was therefore
    // rendering in the operating system's face rather than the committed one, in a
    // product whose thesis is that evidence is set in Geist Mono.
    //
    // The two `@theme inline` declarations are what make the utility name the same
    // decision `body` makes, and `inline` is required: it substitutes the `var()`
    // rather than emitting a variable that points at another variable.
    const fontsCss = readFileSync(path.join(here, 'fonts.css'), 'utf8');
    for (const [utility, variable] of [
      ['--font-sans', '--lupin-font-sans'],
      ['--font-mono', '--lupin-font-mono'],
    ]) {
      expect(
        fontsCss,
        `fonts.css does not publish ${utility}, so ${utility} resolves to Tailwind's ` +
          `default rather than to ${variable}`,
      ).toMatch(new RegExp(`${utility}\\s*:\\s*var\\(${variable}\\)`));
    }
    // And the property they name has to exist, or the utility points at nothing.
    for (const variable of ['--lupin-font-sans', '--lupin-font-mono']) {
      expect(
        new RegExp(`${variable.replace(/-/g, '\\-')}\\s*:\\s*[^;]+;`).test(fontsCss),
        `fonts.css does not define ${variable}`,
      ).toBe(true);
    }
  });

  it('publishes a measure for prose and states that data is not prose', () => {
    // 68ch, not Tailwind's `max-w-prose` and not the 60ch the swiss checklist asks
    // for: the product's prose is a paragraph of explanation next to an instrument, and
    // it runs a little wider than a magazine column because it is not being read as
    // continuous text. It is a *ceiling on prose only*, which is why the value is a
    // named utility rather than a `max-w-*` on a container.
    const declared = themeScale('--max-w-').get('--max-w-measure');
    expect(declared, 'theme.css does not declare --max-w-measure').toBe('68ch');
  });
});

/**
 * The body of a `@media` block, found by brace-matching from the at-rule.
 *
 * Brace-matching rather than a regex up to the first `}`, because these blocks
 * contain nested selector lists with their own braces — a regex that stopped at
 * the first `}` would assert against half the rule and pass.
 */
function mediaBody(atRule: string): string {
  const start = themeCss.indexOf(atRule);
  if (start === -1) throw new Error(`theme.css emits no ${atRule} rule`);
  const open = themeCss.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < themeCss.length; index += 1) {
    if (themeCss[index] === '{') depth += 1;
    else if (themeCss[index] === '}') {
      depth -= 1;
      if (depth === 0) return themeCss.slice(open + 1, index);
    }
  }
  throw new Error(`the ${atRule} rule in theme.css is never closed`);
}

/**
 * The `--lupin-*` a selector declares inside an at-rule.
 *
 * Found by selector rather than by source text, for the reason `themeBlock`
 * above gives: the stylesheet goes through Prettier, which collapses a
 * selector list onto two lines with single quotes, and matching the exact
 * source would fail on a formatting pass rather than on a token.
 *
 * At module scope rather than inside the escape-hatch `describe` it grew up in,
 * because the glass assertions below read the same blocks and a second copy of a
 * brace-matcher is a second thing to keep correct.
 */
function declarationsOf(text: string): Map<string, string> {
  const declared = new Map<string, string>();
  for (const entry of text.matchAll(/(--lupin-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const name = entry[1];
    const value = entry[2];
    if (name !== undefined && value !== undefined) declared.set(name, value.trim());
  }
  return declared;
}

function declaredIn(atRule: string, selector: string): Map<string, string> {
  const body = mediaBody(atRule);
  const wanted = normalise(selector).split(',').map(normalise);
  for (const match of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [, selectors, declarations] = match;
    if (selectors === undefined || declarations === undefined) continue;
    const each = selectors.split(',').map(normalise).filter(Boolean);
    if (!each.every((part) => wanted.includes(part))) continue;
    return declarationsOf(declarations);
  }
  throw new Error(`${atRule} has no block for ${selector}`);
}

const TRANSPARENCY = '@media (prefers-reduced-transparency: reduce)';
const MORE_CONTRAST = '@media (prefers-contrast: more)';
const FORCED = '@media (forced-colors: active)';
const PLANE = [
  '--lupin-surface-sunken',
  '--lupin-surface',
  '--lupin-surface-raised',
  '--lupin-surface-muted',
];

describe('design token source', () => {
  it('exports the token groups consumers index into', () => {
    // **Two, and that is the fix.** This used to assert seven — `colors`, `motion`,
    // `radii`, `shadows`, `spacing`, `typography`, `zIndex` — over five tables whose
    // only importer was this assertion. `tailwindPreset` built from them had no
    // importer anywhere in the repository, so `text-3xl` (the cockpit's `h1`)
    // compiled against Tailwind's default scale rather than any declared one, and
    // `shadows.ts` was a second copy of Tailwind's default shadow scale beside
    // `theme.css`'s measured `--shadow-elevation-1..3`.
    //
    // `colors` and `motion` survive because they have readers: `theme.test.ts` and
    // `motion.test.ts` import them directly, and both assert against the stylesheet
    // the values ship in. The five that had neither are gone, and their scales are
    // asserted from `theme.css` below instead.
    expect(Object.keys(tokens).sort()).toEqual(['colors', 'motion']);
  });

  it('defines an 11-step ramp for every hue', () => {
    expect(Object.keys(ramps).length).toBeGreaterThan(0);
    for (const [name, ramp] of Object.entries(ramps)) {
      const steps = Object.keys(ramp);
      // Guards against the previous `toBeDefined()` check, which passed for `{}`.
      expect(steps, `ramp ${name} is empty`).toHaveLength(11);
      for (const step of steps) {
        const value: string | undefined = (ramp as Record<string, string>)[step];
        expect(value, `ramp ${name} step ${step} is missing`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });

  it('defines the motion token group with real values', () => {
    expect(Object.keys(tokens.motion.duration).length).toBeGreaterThan(1);
    expect(Object.keys(tokens.motion.easing).length).toBeGreaterThan(1);
  });

  it('has no tailwind preset to keep in step with the stylesheet', () => {
    // `tailwindPreset` was the whole reason the five tables were reachable: a preset
    // is a *second* Tailwind theme, and a second Tailwind theme in a repository whose
    // landed decision is "CSS stays the single token authority, no build step" is the
    // defect `no-second-authority` exists to prevent. Asserted over the files rather
    // than over an import, because an export nobody imports still imports fine — the
    // previous `tokens` object was exactly that, and it took four waves to notice.
    const offenders = tokenSourceFiles().filter((file) => /tailwindPreset/.test(file.body));
    expect(
      offenders.map((file) => file.name),
      'a second Tailwind theme is back in the tokens directory beside the stylesheet that owns it',
    ).toEqual([]);
  });

  it('declares every semantic colour name in the shipped theme', () => {
    const declared = declaredColorNames(themeCss);
    for (const name of Object.keys(semanticColorTokens)) {
      expect(declared, `theme.css does not declare --color-${name}`).toContain(name);
    }
  });

  it('maps every declared colour name onto a variable the theme defines', () => {
    const defined = definedVariableNames(themeCss);
    for (const match of themeCss.matchAll(
      /--color-[a-z0-9-]+\s*:\s*var\((--lupin-[a-z0-9-]+)\)/g,
    )) {
      expect(defined, `theme.css maps onto the undefined ${match[1]}`).toContain(match[1]);
    }
  });

  it('points every semantic token at a variable the theme actually defines', () => {
    const defined = definedVariableNames(themeCss);
    for (const [name, variable] of Object.entries(semanticColorTokens)) {
      expect(defined, `${name} points at undefined ${variable}`).toContain(variable);
    }
  });

  it('defines a value for every semantic token in both themes', () => {
    for (const selector of BOTH_SELECTORS) {
      for (const variable of new Set(Object.values(semanticColorTokens))) {
        expect(variableValue(selector, variable), `${variable} in ${selector}`).toMatch(
          /^oklch\(\s*[\d.]+%\s+[\d.]+\s+[\d.]+\s*\)$/i,
        );
      }
    }
  });

  it('keeps only Tailwind built-ins outside the theme', () => {
    const declared = declaredColorNames(themeCss);
    // No exceptions. The glass fill was the one derived colour and the plane is flat now,
    // so every `--color-*` is a semantic token or a Tailwind built-in.
    for (const name of declared) {
      expect(
        Object.keys(semanticColorTokens).includes(name) ||
          (builtInColorNames as readonly string[]).includes(name),
        `--color-${name} is neither a semantic token nor a Tailwind built-in`,
      ).toBe(true);
    }
  });

  describe('contrast in the theme that actually ships', () => {
    it.each(BOTH_SELECTORS)('meets 4.5:1 for foreground on surface in %s', (selector) => {
      const ratio = contrastRatio(
        variableValue(selector, '--lupin-fg'),
        variableValue(selector, '--lupin-surface'),
      );
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    });

    it.each(BOTH_SELECTORS)(
      'meets 3:1 for danger against surface in %s, because it backs the destructive button',
      (selector) => {
        const ratio = contrastRatio(
          variableValue(selector, '--lupin-danger'),
          variableValue(selector, '--lupin-surface'),
        );
        expect(ratio).toBeGreaterThanOrEqual(3);
      },
    );

    /**
     * The remaining text tokens, against the background each one is actually
     * painted on.
     *
     * These four were the untested half of the palette. `--lupin-fg-muted` is
     * what `text-fg-muted` and `text-text-secondary`/`text-text-muted` resolve
     * to, and it backs the run id, the timestamps, the helper text and every
     * empty-state description in the product — all of them text, and therefore
     * held to 4.5:1, not the 3:1 that applies to large text and UI edges.
     *
     * `--lupin-accent` is the token behind `text-primary` (link and button
     * text) and `border-focus`. As *text* it needs 4.5:1; as a focus ring it
     * needs 3:1 against the adjacent colour, which is why it is checked against
     * both backgrounds rather than only the lighter one.
     */
    it.each(BOTH_SELECTORS)('meets 4.5:1 for muted text on both surfaces in %s', (selector) => {
      for (const background of ['--lupin-surface', '--lupin-surface-muted']) {
        const ratio = contrastRatio(
          variableValue(selector, '--lupin-fg-muted'),
          variableValue(selector, background),
        );
        expect(
          ratio,
          `--lupin-fg-muted on ${background} in ${selector} is ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });

    /**
     * `text-secondary` and `text-muted` are not variables of their own — they are
     * Tailwind colour names the theme maps onto `--lupin-fg-muted`. Asserting
     * that mapping exists is what stops `--lupin-text-secondary` and
     * `--lupin-text-muted` from silently becoming untested names, since the
     * contrast numbers above are the only ones that cover them.
     */
    it('resolves the secondary and muted text names onto the tested token', () => {
      expect(semanticColorTokens['text-secondary']).toBe('--lupin-fg-muted');
      expect(semanticColorTokens['text-muted']).toBe('--lupin-fg-muted');
    });

    it.each(BOTH_SELECTORS)(
      'meets 4.5:1 for accent text on surface in %s, because it backs link and button text',
      (selector) => {
        const ratio = contrastRatio(
          variableValue(selector, '--lupin-accent'),
          variableValue(selector, '--lupin-surface'),
        );
        expect(ratio, `--lupin-accent on surface in ${selector}`).toBeGreaterThanOrEqual(4.5);
      },
    );

    it.each(BOTH_SELECTORS)(
      'meets 3:1 for accent against both surfaces in %s, because it backs the focus ring',
      (selector) => {
        for (const background of ['--lupin-surface', '--lupin-surface-muted']) {
          const ratio = contrastRatio(
            variableValue(selector, '--lupin-accent'),
            variableValue(selector, background),
          );
          expect(
            ratio,
            `--lupin-accent on ${background} in ${selector} is ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(3);
        }
      },
    );

    /**
     * The status colours.
     *
     * `success`, `warning` and `danger` are each used two ways: as text (a badge
     * label, an alert body) and as a large swatch or border (the `Alert` tint,
     * the `StatCard` trend). Text is 4.5:1; the swatch is 3:1. The tint variants
     * paint the colour over a 10%-opacity background whose *effective* colour is a
     * blend of the token and the surface, so that is what the ratio is computed
     * against — measuring the pure token against the pure surface would be
     * measuring a colour the product never renders.
     */
    it.each(BOTH_SELECTORS)(
      'meets 3:1 for the status colours against surface in %s, because they back borders and swatches',
      (selector) => {
        for (const token of ['--lupin-success', '--lupin-warning', '--lupin-danger']) {
          const ratio = contrastRatio(
            variableValue(selector, token),
            variableValue(selector, '--lupin-surface'),
          );
          expect(
            ratio,
            `${token} on surface in ${selector} is ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(3);
        }
      },
    );

    it.each(BOTH_SELECTORS)(
      'meets 4.5:1 for success and warning as text on surface in %s',
      (selector) => {
        for (const token of ['--lupin-success', '--lupin-warning']) {
          const ratio = contrastRatio(
            variableValue(selector, token),
            variableValue(selector, '--lupin-surface'),
          );
          expect(
            ratio,
            `${token} as text on surface in ${selector} is ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      },
    );

    /**
     * `Alert` and `Toast` render `text-warning` on `bg-warning/10`, and
     * `text-success` on `bg-success/10`; the status pill (`Status`) does the same for all four
     * tones, `text-info` on `bg-info/10` for a run in progress included. That pairing has to be
     * measured as the blend it produces, because the 10% tint raises the background luminance
     * and *lowers* the contrast — a ratio computed against the untinted surface would
     * pass while the shipped rendering failed.
     */
    it.each(BOTH_SELECTORS)(
      'meets 4.5:1 for a status colour on its own 10% tint in %s',
      (selector) => {
        for (const token of [
          '--lupin-success',
          '--lupin-warning',
          '--lupin-danger',
          '--lupin-info',
        ]) {
          const tint = blend(
            variableValue(selector, token),
            variableValue(selector, '--lupin-surface'),
            0.1,
          );
          const ratio = contrastRatio(variableValue(selector, token), tint);
          expect(
            ratio,
            `${token} on its 10% tint in ${selector} is ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      },
    );

    /**
     * Text painted on a saturated fill: the primary button, the destructive
     * button, the filled badge.
     *
     * This pairing is why `--lupin-on-fill` exists. It cannot be expressed
     * against `--lupin-fg`, because the two palettes need opposite answers:
     * the dark fills are light, so white on `--lupin-accent` measures 3.68:1,
     * and the light fills are dark, so `--lupin-fg` on `--lupin-success`
     * measured 6.04:1 before the status tokens were darkened and 2.79:1 after.
     * One hardcoded value cannot be right for both.
     */
    it.each(BOTH_SELECTORS)(
      'meets 4.5:1 for the on-fill foreground on every filled surface in %s',
      (selector) => {
        for (const fill of [
          '--lupin-accent',
          '--lupin-success',
          '--lupin-warning',
          '--lupin-danger',
        ]) {
          const ratio = contrastRatio(
            variableValue(selector, '--lupin-on-fill'),
            variableValue(selector, fill),
          );
          expect(
            ratio,
            `--lupin-on-fill on ${fill} in ${selector} is ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      },
    );

    /**
     * `--lupin-border` is deliberately *not* asserted here.
     *
     * It measures 1.31:1 in dark and 1.27:1 in light, which is below the 3:1 of
     * WCAG 1.4.11 for "visual information required to identify a control". Most
     * of what this token draws is decoration — a card edge, a divider — where
     * 1.4.11 does not apply, but the `Input`, `Select` and `Textarea` borders are
     * the only thing delineating those controls, so the token does owe 3:1. That
     * is a whole-palette decision, not a token test, and re-tuning it here would
     * change the surface treatment of the entire product on the strength of an
     * assertion nobody asked for. It is recorded here so the gap is not lost.
     */
    it('records the border ratio in both themes, because it does not meet 3:1', () => {
      const measured = BOTH_SELECTORS.map((selector) =>
        contrastRatio(
          variableValue(selector, '--lupin-border'),
          variableValue(selector, '--lupin-surface'),
        ),
      );
      // A reminder, not a gate: flip this assertion to `toBeGreaterThanOrEqual(3)`
      // when the border ramp is re-tuned, and delete this comment with it.
      expect(measured.every((ratio) => ratio < 3)).toBe(true);
    });
  });

  /**
/**
   * The plane.
   *
   * Four steps (D6-1), and the property worth asserting is not any individual
   * ratio — it is the *order*. A surface gets lighter as it rises in dark mode
   * and closer to white in light mode, and that ordering is what makes "raised"
   * mean something: a component that picks `bg-surface-raised` is picking a step
   * unambiguously above `bg-surface`, and re-tuning one value cannot invert the
   * stack without this failing.
   *
   * The threshold is `> 1`, not a comfortable margin, and that is deliberate. The
   * four dark steps sit within a few percent of each other on purpose — a plane
   * whose steps are far apart stops reading as one plane — so an assertion with a
   * round number in it would be asserting that the plane has more separation than
   * the design wants. What must hold is strictness: two steps at the same
   * luminance are not two steps, and `bg-surface-raised` rendering identically to
   * `bg-surface` is precisely the failure a token test is here to catch.
   */
  describe('the plane has an order', () => {
    it('keeps the four steps distinct, with sunken behind the panels and raised between base and inset', () => {
      // Three claims, each of which is a different mistake:
      //
      //  - **`sunken` is the darkest step in both themes.** It is the page behind
      //    the panels, so if it were ever *lighter* than a panel the product would
      //    be drawing a hole where the chrome should be.
      //  - **`raised` lies strictly between the base and the inset.** A control
      //    painted on `raised` has to read as a control: at the base it is
      //    invisible, at the inset it looks like a well.
      //  - **The direction from base to inset inverts between the themes.** Dark
      //    rises with lightness, light falls toward white. If one theme's plane
      //    were a copy of the other's, the same token would mean "raised" in one
      //    and "recessed" in the other — and the names do not change with the
      //    theme, so one of them would be lying.
      for (const selector of BOTH_SELECTORS) {
        const luminance = (variable: string): number =>
          relativeLuminance(...hexChannels(variableValue(selector, variable)));
        const sunken = luminance('--lupin-surface-sunken');
        const base = luminance('--lupin-surface');
        const raised = luminance('--lupin-surface-raised');
        const inset = luminance('--lupin-surface-muted');

        for (const [name, value] of [
          ['--lupin-surface', base],
          ['--lupin-surface-raised', raised],
          ['--lupin-surface-muted', inset],
        ] as const) {
          expect(
            value,
            `${name} (${String(value)}) is not lighter than --lupin-surface-sunken ` +
              `(${String(sunken)}) in ${selector}, so the page is not behind the panels`,
          ).toBeGreaterThan(sunken);
        }
        const aboveBase = raised > base;
        expect(
          aboveBase ? inset > raised : inset < raised,
          `--lupin-surface-raised (${String(raised)}) is not between --lupin-surface ` +
            `(${String(base)}) and --lupin-surface-muted (${String(inset)}) in ${selector}`,
        ).toBe(true);
      }

      // And the inversion itself, stated once across the pair so a single theme
      // passing its own direction cannot hide a plane copied into both.
      const direction = (selector: string): 'rising' | 'falling' =>
        relativeLuminance(...hexChannels(variableValue(selector, '--lupin-surface-muted'))) >
        relativeLuminance(...hexChannels(variableValue(selector, '--lupin-surface')))
          ? 'rising'
          : 'falling';
      expect(direction(DARK_SELECTOR)).toBe('rising');
      expect(direction(LIGHT_SELECTOR)).toBe('falling');
    });
  });

  /**
   * Every new token, measured against the background it is actually painted on.
   *
   * The rule this repository keeps hitting is that a token with no contrast case
   * is a token with no measured value: the assertions in this file are
   * hand-written, so adding a variable to `theme.css` does not add a number here.
   * The four plane steps and the second border arrived that way, and a token
   * nobody measured is a token nobody can tell is wrong.
   *
   * Every pair below is a real pairing in the product — a background a token is
   * painted on, or a foreground drawn on a fill — rather than a cross product of
   * every token against every surface. 4.5 for anything carrying text, 3 for
   * anything that is a border, a swatch or a focus ring.
   */
  describe('every token has a measured pair', () => {
    /**
     * The four plane steps, in the order they stack.
     */
    const PLANE = [
      '--lupin-surface-sunken',
      '--lupin-surface',
      '--lupin-surface-raised',
      '--lupin-surface-muted',
    ];

    /**
     * Every pairing that is a real surface in the product, and the minimum each one
     * owes: 4.5 wherever text is drawn, 3 for a border, a swatch or a ring.
     *
     * **A table rather than seven cases, because seven cases were the same loop with a
     * different token in it** — a repetition, and the seventh one was the only function
     * in this file whose complexity counted against the ceiling. What cannot be shared
     * is the third column: it is the statement of *where* in the product the pairing
     * occurs, and a contrast ratio without one is a number somebody chose.
     */
    const PAIRS: ReadonlyArray<readonly [string, number, string]> = [
      [
        '--lupin-fg',
        4.5,
        'body text: the app shell paints `bg-surface-sunken` behind content that carries it',
      ],
      [
        '--lupin-fg-muted',
        4.5,
        'the run id, the timestamps and the helper text, and the evidence panel sets them on the sunken plane',
      ],
      [
        '--lupin-border-strong',
        3,
        'the only edge delineating an `Input`, a `Select`, a `Textarea` or a `Toggle` — WCAG 1.4.11',
      ],
      [
        '--lupin-info',
        4.5,
        '`Alert` renders `text-info` the way it renders `text-success`, so decoupling info from the accent moved it from being measured as the accent to being measured as a status colour',
      ],
      [
        '--lupin-accent',
        4.5,
        'text-primary, so it is text on every step a link can appear on rather than only the one the first draft of this suite happened to name',
      ],
    ];

    it.each(BOTH_SELECTORS)(
      'meets its stated minimum on every plane step it is painted on, in %s',
      (selector) => {
        for (const [variable, minimum, pairing] of PAIRS) {
          const foreground = variableValue(selector, variable);
          for (const background of PLANE) {
            expectAtLeast(
              contrastRatio(foreground, variableValue(selector, background)),
              minimum,
              `${variable} on ${background} in ${selector} — ${pairing}`,
            );
          }
        }
      },
    );

    it.each(BOTH_SELECTORS)(
      'meets 4.5:1 for every status colour on its own 10% tint, over the base and the raised step, in %s',
      (selector) => {
        // The tint raises the background luminance and *lowers* the contrast, so a
        // ratio computed against the untinted surface passes while the shipped
        // rendering fails. Both steps are checked because an `Alert` on a `Card` is a
        // real pairing and a card's surface is the raised step.
        const status = ['--lupin-success', '--lupin-warning', '--lupin-danger', '--lupin-info'];
        for (const token of status) {
          for (const background of ['--lupin-surface', '--lupin-surface-raised']) {
            const tint = blend(
              variableValue(selector, token),
              variableValue(selector, background),
              0.1,
            );
            expectAtLeast(
              contrastRatio(variableValue(selector, token), tint),
              4.5,
              `${token} on its 10% tint over ${background} in ${selector}`,
            );
          }
        }
      },
    );
    /**
     * The perceptual floor behind the WCAG ratio, for the three tokens that carry text.
     *
     * Lc 90 is APCA's "preferred for body text", Lc 60 its minimum for content text (the
     * accent is link and button text), and Lc 50 the floor this palette sets for muted
     * helper text — the run id, the timestamp — which is short, never body copy, and
     * already owes 4.5:1 under WCAG 2 above.
     */
    const APCA_FLOORS: ReadonlyArray<readonly [string, number]> = [
      ['--lupin-fg', 90],
      ['--lupin-accent', 60],
      ['--lupin-fg-muted', 50],
    ];

    it.each(BOTH_SELECTORS)(
      'meets the APCA floor for every text token on every plane step, in %s',
      (selector) => {
        for (const [variable, floor] of APCA_FLOORS) {
          for (const background of PLANE) {
            const lc = Math.abs(
              apcaContrast(variableValue(selector, variable), variableValue(selector, background)),
            );
            expect(
              lc,
              `${variable} on ${background} in ${selector} is Lc ${lc.toFixed(1)}, and owes Lc ${String(floor)}`,
            ).toBeGreaterThanOrEqual(floor);
          }
        }
        const label = Math.abs(
          apcaContrast(
            variableValue(selector, '--lupin-on-fill'),
            variableValue(selector, '--lupin-accent'),
          ),
        );
        expect(
          label,
          `the primary button label is Lc ${label.toFixed(1)} on the accent in ${selector}`,
        ).toBeGreaterThanOrEqual(60);
      },
    );
  });

  describe('the hues are the ones the decision names', () => {
    /**
     * Colour is meaning. The accent is not in this table because it is not a verdict: it
     * is the brand blue (design language v3), used for focus, the active state, links and the primary fill,
     * and the case below holds it at least 20 degrees from info so it is never read as one.
     */
    const HUES: ReadonlyArray<readonly [string, string, number]> = [
      ['success', '--lupin-success', 148],
      ['warning', '--lupin-warning', 72],
      ['danger', '--lupin-danger', 25],
      ['info', '--lupin-info', 210],
    ];

    /** The shortest way round the hue circle, so 253 and 3 are 10 apart. */
    function hueDistance(left: number, right: number): number {
      const difference = Math.abs(left - right);
      return Math.min(difference, 360 - difference);
    }

    it.each(BOTH_SELECTORS)(
      'lands every hue within 3 degrees of its decision in %s',
      (selector) => {
        for (const [name, variable, expected] of HUES) {
          const measured = oklch(variableValue(selector, variable)).hue;
          const distance = hueDistance(measured, expected);
          expect(
            distance,
            `${name} (${variable}) in ${selector} is at hue ${measured.toFixed(1)}, which is ` +
              `${distance.toFixed(1)} degrees from the decided ${String(expected)}`,
          ).toBeLessThanOrEqual(3);
        }
      },
    );

    it.each(BOTH_SELECTORS)('keeps the accent the Lupin blue in %s', (selector) => {
      // The accent is the brand: blue (v3), the colour of the site's wordmark dot and primary
      // action. Held to a hue band rather than one number, because each theme tunes its
      // lightness and a few degrees of hue move with it.
      const accent = oklch(variableValue(selector, '--lupin-accent'));
      expect(
        accent.hue,
        `the accent is at hue ${accent.hue.toFixed(1)} in ${selector}, outside the blue band 230–250`,
      ).toBeGreaterThanOrEqual(230);
      expect(accent.hue).toBeLessThanOrEqual(250);
      expect(
        accent.chroma,
        `the accent has chroma ${accent.chroma.toFixed(3)} in ${selector}, so it reads as a grey`,
      ).toBeGreaterThanOrEqual(0.08);
    });

    it.each(BOTH_SELECTORS)(
      'keeps the accent visibly apart from info, so the brand is never read as a note, in %s',
      (selector) => {
        // Info is slate at 210 and the accent blue at about 240. Twenty degrees is the
        // same separation the run states are held to below, for the same reason.
        const distance = hueDistance(
          oklch(variableValue(selector, '--lupin-accent')).hue,
          oklch(variableValue(selector, '--lupin-info')).hue,
        );
        expect(
          distance,
          `accent and info are ${distance.toFixed(1)} degrees apart`,
        ).toBeGreaterThanOrEqual(20);
      },
    );

    it.each(BOTH_SELECTORS)('keeps info quieter than every verdict in %s', (selector) => {
      const info = oklch(variableValue(selector, '--lupin-info'));
      // Info is steel: a note, never a verdict. Every run state is at least half as
      // saturated again as info, so the two read as different kinds of thing.
      const quietest = Math.min(
        ...['--lupin-success', '--lupin-warning', '--lupin-danger'].map(
          (token) => oklch(variableValue(selector, token)).chroma,
        ),
      );
      expect(
        info.chroma * 1.5,
        'info is as saturated as a verdict, so a reader cannot tell a note from a result',
      ).toBeLessThan(quietest);
    });

    it('keeps every pair of run states 20 degrees apart', () => {
      // 20 degrees of OKLab hue is about where two hues stop being separable by
      // hue alone. Below it the palette is relying on saturation as well as hue,
      // which is exactly what a reader with a colour vision deficiency cannot do.
      const RUN_STATES = HUES.filter(([name]) => name !== 'info');
      for (const selector of BOTH_SELECTORS) {
        const hues = RUN_STATES.map(([name, variable]) => ({
          name,
          hue: oklch(variableValue(selector, variable ?? '')).hue,
        }));
        for (let left = 0; left < hues.length; left += 1) {
          for (let right = left + 1; right < hues.length; right += 1) {
            const a = hues[left];
            const b = hues[right];
            if (a === undefined || b === undefined) continue;
            const distance = hueDistance(a.hue, b.hue);
            expect(
              distance,
              `${a.name} and ${b.name} are ${distance.toFixed(1)} degrees apart in ${selector}`,
            ).toBeGreaterThanOrEqual(20);
          }
        }
      }
    });
  });

  /**
   * The three escape hatches, one assertion each.
   *
   * `prefers-reduced-motion` lives in `motion.css` and is asserted in
   * `motion.test.ts`; it is deliberately **not** duplicated here, because a second
   * copy of one media query is a second authority for it and this file's job is
   * the colour plane.
   *
   * Each of the other three is its own `it`, because they are three different
   * user requests with three different failure modes: one removes alpha, one
   * raises contrast, and one hands the palette to the operating system. A single
   * assertion that all three blocks exist would pass on three empty blocks.
   */
  describe('the escape hatches degrade rather than override', () => {
    /**
     * The four plane steps as they will actually be painted under an at-rule.
     *
     * The block's own declarations win over the base theme's, because a block
     * that restates a surface changes which surface the border is measured
     * against. Measuring against the base value would be the RF-9 shape: a real
     * comparison against the wrong input.
     */
    function planeUnder(atRule: string, selector: string): string[] {
      const declared = declaredIn(atRule, selector);
      return PLANE.map((variable) => declared.get(variable) ?? variableValue(selector, variable));
    }

    it('strengthens both borders under prefers-reduced-transparency', () => {
      // The glass phase does not ship, so what this media query does today is the
      // half of it that applies to a plane this dark: a user who has asked for no
      // transparency gets the two greys that carry the least information pushed
      // apart, so nothing they read sits one step from its background.
      for (const selector of BOTH_SELECTORS) {
        const declared = declaredIn(TRANSPARENCY, selector);
        const backgrounds = planeUnder(TRANSPARENCY, selector);
        for (const variable of ['--lupin-border', '--lupin-border-strong']) {
          const value = declared.get(variable);
          if (value === undefined) {
            throw new Error(`${TRANSPARENCY} does not name ${variable} for ${selector}`);
          }
          for (const background of backgrounds) {
            const ratio = contrastRatio(value, background);
            expect(
              ratio,
              `${variable} under reduced transparency is ${ratio.toFixed(2)}:1 on ${background} ` +
                `in ${selector}, so nothing about the plane got more legible`,
            ).toBeGreaterThanOrEqual(3);
          }
        }
      }
    });

    /**
     * A token the media query must name, or the block is not doing what it claims.
     *
     * A thrown `Error` rather than an `expect`, because a failing expectation here
     * would read "expected undefined to be a string" — the assertion that matters is
     * the one about the value, and it cannot run until this one has passed.
     *
     * @param {Map<string, string>} declared
     * @param {string} variable
     * @param {string} atRule
     * @param {string} selector
     * @returns {string}
     */
    function requireToken(
      declared: Map<string, string>,
      variable: string,
      atRule: string,
      selector: string,
    ): string {
      const value = declared.get(variable);
      if (value === undefined) {
        throw new Error(`${atRule} does not name ${variable} for ${selector}`);
      }
      return value;
    }

    function assertMoreContrast(selector: string): void {
      const declared = declaredIn(MORE_CONTRAST, selector);
      const base = variableValue(selector, '--lupin-fg-muted');
      const raised = requireToken(declared, '--lupin-fg-muted', MORE_CONTRAST, selector);

      // Toward the full foreground in both themes: up in dark, down in light.
      // A `--lupin-fg` comparison would be the wrong assertion, because the media
      // query deliberately stops short of it — the point is more contrast, not the
      // maximum.
      const towardFg =
        relativeLuminance(...hexChannels(raised)) - relativeLuminance(...hexChannels(base));
      const isDark =
        relativeLuminance(...hexChannels(variableValue(selector, '--lupin-fg'))) >
        relativeLuminance(...hexChannels(base));
      expect(
        isDark ? towardFg : -towardFg,
        `--lupin-fg-muted under prefers-contrast: more moved away from the foreground in ${selector}`,
      ).toBeGreaterThan(0);

      // And the raised value still has to clear 4.5:1, or the media query has traded a
      // working palette for a broken one.
      for (const background of PLANE) {
        const value = declared.get(background) ?? variableValue(selector, background);
        expectAtLeast(
          contrastRatio(raised, value),
          4.5,
          `--lupin-fg-muted under prefers-contrast: more on ${background} in ${selector}`,
        );
      }
      for (const variable of ['--lupin-border', '--lupin-border-strong']) {
        const value = requireToken(declared, variable, MORE_CONTRAST, selector);
        for (const background of PLANE) {
          expectAtLeast(
            contrastRatio(value, variableValue(selector, background)),
            3,
            `${variable} under prefers-contrast: more on ${background} in ${selector}`,
          );
        }
      }

      // The status hues and the accent are deliberately untouched: they already clear
      // 4.5:1, and pushing them further would put `--lupin-on-fill` below it, which
      // fixes one contrast request by breaking a different one.
      for (const untouched of [
        '--lupin-success',
        '--lupin-warning',
        '--lupin-danger',
        '--lupin-info',
        '--lupin-accent',
      ]) {
        expect(
          declared.has(untouched),
          `${MORE_CONTRAST} restates ${untouched}, which changes what sits on top of it`,
        ).toBe(false);
      }
    }

    it('raises muted text and both borders under prefers-contrast: more', () => {
      for (const selector of BOTH_SELECTORS) assertMoreContrast(selector);
    });

    it('hands the borders and the plane to the OS under forced-colors', () => {
      // One block for both themes: in forced-colors mode the two themes are the
      // same screen, and keeping two values would be keeping a distinction the
      // user cannot see.
      const declared = declaredIn(FORCED, ":root, [data-theme='dark'], [data-theme='light']");
      expect(declared.get('--lupin-border')).toBe('CanvasText');
      expect(declared.get('--lupin-border-strong')).toBe('CanvasText');
      for (const surface of PLANE) {
        expect(declared.get(surface), `${surface} is not handed to the OS`).toBe('Canvas');
      }
      // `forced-color-adjust: none` anywhere in the tree would put a colour the
      // user did not choose back on screen, which is the one outcome this query
      // exists to prevent. Matched as a *declaration*, not as a word: the reason is
      // written in the comment beside this rule, and a test that matched the prose
      // would fail on its own explanation.
      expect(themeCss).not.toMatch(/forced-color-adjust\s*:/);
    });

    it('does not duplicate prefers-reduced-motion, which motion.css owns', () => {
      expect(themeCss).not.toContain('prefers-reduced-motion');
    });
  });
});

/**
 * The plane is flat.
 *
 * Glass and the page wash are gone: the product reads as an instrument, and every figure
 * sits on a colour the stylesheet declares rather than on a composite of whatever happens
 * to be behind it. These cases fail if either comes back, by token, by utility or by a raw
 * `backdrop-filter` in the stylesheet.
 */
describe('the plane is flat', () => {
  // Declarations only: the prose in theme.css may name what was removed and why.
  const declarations = themeCss.replace(/\/\*[\s\S]*?\*\//g, '');

  /** The whole `@utility <name> { … }` block, brace-matched, or '' when absent. */
  function utilityBlock(name: string): string {
    const start = declarations.indexOf(`@utility ${name} {`);
    if (start === -1) return '';
    const open = declarations.indexOf('{', start);
    const close = closingBrace(declarations, open);
    return close === -1 ? '' : declarations.slice(start, close + 1);
  }

  /** The body of that block. */
  function utilityBody(name: string): string {
    const block = utilityBlock(name);
    return block === '' ? '' : block.slice(block.indexOf('{') + 1, -1);
  }

  /** A declaration's value wherever it is declared, read to its semicolon. */
  function themeValueAnywhere(variable: string): string {
    const escaped = variable.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
    const match = new RegExp(`${escaped}\\s*:\\s*([^;]+);`).exec(declarations);
    return match?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
  }

  it('declares no glass token, no glass utility and no glass shadow', () => {
    expect(declarations, 'theme.css declares a glass token again').not.toMatch(
      /--lupin-glass-[a-z-]+\s*:/,
    );
    expect(declarations, 'theme.css publishes `bg-glass` again').not.toMatch(/--color-glass\s*:/);
    expect(declarations, 'theme.css publishes a backdrop utility again').not.toMatch(
      /--backdrop-[a-z-]+\s*:/,
    );
    expect(declarations, 'theme.css declares `shadow-glass` again').not.toMatch(
      /--shadow-glass\s*:/,
    );
  });

  it('sets the backdrop filter in the two materials only, and nowhere else in the stylesheet', () => {
    // Two materials, each measured: `surface-translucent` for what floats over anything
    // (palette, dialogs, popovers, toasts) and `surface-pane` for what sits on the shell only
    // (panels and the sidebar, glass redesign v4). A `backdrop-filter` anywhere else in the
    // stylesheet is a third, unreviewed glass.
    for (const name of ['surface-translucent', 'surface-pane']) {
      const utility = utilityBody(name);
      expect(utility, `theme.css declares no ${name} utility`).not.toBe('');
      expect(utility).toMatch(/backdrop-filter\s*:/);
    }
    expect(
      declarations
        .replace(utilityBlock('surface-translucent'), '')
        .replace(utilityBlock('surface-pane'), ''),
      'the backdrop filter is set outside the two material utilities',
    ).not.toMatch(/backdrop-filter\s*:/);
  });

  describe('the pane material (glass redesign, v4)', () => {
    it('bounds every field of the shell light by the strength the pane is measured over', () => {
      const shell = themeValueAnywhere('--lupin-gradient-shell');
      const fields = shell.match(/color-mix\([^)]*\)[^)]*\)/gu) ?? [];
      expect(fields.length).toBeGreaterThanOrEqual(3);
      for (const field of fields) {
        expect(field, 'a shell field with a literal strength').toMatch(
          /var\(--lupin-shell-strength\)/u,
        );
      }
    });

    it('blurs only the outermost pane, so a pane inside a pane stays glass depth 1', () => {
      // The rendering budget holds every route to glass depth 1. A pane nested in a pane would
      // sample a backdrop that is already blurred, at twice the compositing cost, for nothing
      // the eye can see; the inner one is a tint of the one it sits on instead.
      const utility = utilityBody('surface-pane');
      const nested = utility.match(/&:where\(\.surface-pane \*\)::before\s*\{([^}]*)\}/u)?.[1];
      expect(nested, 'no rule for a pane inside a pane').toBeDefined();
      expect(nested).toMatch(/backdrop-filter:\s*none/u);
      expect(nested).toMatch(
        /background-color:\s*color-mix\(in oklab, var\(--lupin-fg\) \d+%, transparent\)/u,
      );
    });

    it('starts opaque, and turns translucent only where blur exists', () => {
      const utility = utilityBody('surface-pane');
      expect(utility.trimStart()).toMatch(/^background-color:\s*var\(--lupin-surface\)/);
      expect(utility).toMatch(/@supports \(backdrop-filter: blur\(1px\)\)/);
    });

    it('blurs on a ::before layer, so fixed menus inside a pane still anchor to the viewport', () => {
      // A backdrop-filter on the element itself makes it the containing block for every
      // `position: fixed` descendant; MenuButton and Popover are fixed and not portalled.
      const utility = utilityBody('surface-pane');
      const before = utility.indexOf('&::before');
      expect(before).toBeGreaterThan(-1);
      const firstFilter = utility.search(/backdrop-filter:\s*blur\(var/u);
      expect(firstFilter).toBeGreaterThan(before);
    });

    it.each([
      '@media (prefers-reduced-transparency: reduce)',
      '@media (prefers-contrast: more)',
      '@media (forced-colors: active)',
    ])('goes fully opaque, with no backdrop filter, under %s', (query) => {
      const utility = utilityBody('surface-pane');
      const at = utility.indexOf(query);
      expect(at, `surface-pane has no ${query} block`).toBeGreaterThan(-1);
      const next = utility.indexOf('@media', at + query.length);
      const block = utility.slice(at, next === -1 ? undefined : next);
      expect(block).toMatch(/backdrop-filter:\s*none/);
      expect(block).toMatch(/background-color:\s*var\(--lupin-surface\)/);
    });

    it.each(BOTH_SELECTORS)(
      'keeps every text token at 4.5:1 on the pane over the shell, dark and lit, in %s',
      (selector) => {
        // A pane sits on the shell and nowhere else, so what is behind it is bounded: the
        // sunken plane where no field reaches, and the strongest field at its declared strength.
        // Each field is measured at that strength plus a ten-point margin, blended in sRGB.
        const opacity = Number.parseFloat(variableValue(selector, '--lupin-pane-opacity')) / 100;
        const strength = Number.parseFloat(variableValue(selector, '--lupin-shell-strength')) / 100;
        expect(opacity, 'no --lupin-pane-opacity').toBeGreaterThan(0);
        expect(strength, 'no --lupin-shell-strength').toBeGreaterThan(0);
        const hex = (value: string) =>
          `#${hexChannels(value)
            .map((c) => c.toString(16).padStart(2, '0'))
            .join('')}`;
        const sunken = hex(variableValue(selector, '--lupin-surface-sunken'));
        const behinds = [
          sunken,
          ...['--lupin-accent', '--lupin-accent-3', '--lupin-info'].map((field) =>
            blend(hex(variableValue(selector, field)), sunken, Math.min(1, strength + 0.1)),
          ),
        ];
        const fill = hex(variableValue(selector, '--lupin-surface-raised'));
        for (const behind of behinds) {
          const tint = blend(fill, behind, opacity);
          for (const text of ['--lupin-fg', '--lupin-fg-muted', '--lupin-accent']) {
            expectAtLeast(
              contrastRatio(variableValue(selector, text), tint),
              4.5,
              `${text} on the pane over ${behind} in ${selector}`,
            );
          }
        }
      },
    );
  });

  it('starts the translucent surface opaque, and turns it translucent only where blur exists', () => {
    // The first declaration is the fallback a browser without backdrop-filter keeps: an
    // opaque plane step. The translucent fill is inside `@supports`, so no browser ever
    // shows a see-through panel with nothing blurring what is behind it.
    const utility = utilityBody('surface-translucent');
    expect(utility.trimStart()).toMatch(/^background-color:\s*var\(--lupin-surface-raised\)/);
    expect(utility).toMatch(/@supports \(backdrop-filter: blur\(1px\)\)/);
  });

  it.each([
    '@media (prefers-reduced-transparency: reduce)',
    '@media (prefers-contrast: more)',
    '@media (forced-colors: active)',
  ])('goes fully opaque, with no backdrop filter, under %s', (query) => {
    const utility = utilityBody('surface-translucent');
    const at = utility.indexOf(query);
    expect(at, `surface-translucent has no ${query} block`).toBeGreaterThan(-1);
    const block = utility.slice(at, utility.indexOf('}', at));
    expect(block).toMatch(/backdrop-filter:\s*none/);
    expect(block).toMatch(/background-color:\s*var\(--lupin-surface-raised\)/);
  });

  it.each(BOTH_SELECTORS)(
    'keeps every text token at 4.5:1 on the tint, whatever is behind it, in %s',
    (selector) => {
      // Legibility on glass cannot depend on what happens to scroll underneath, so the
      // tint is measured composited over the two extremes — pure black and pure white.
      // Anything real behind it sits between them, so it cannot do worse.
      const opacity = Number.parseFloat(themeValueAnywhere('--lupin-translucent-opacity')) / 100;
      expect(opacity, 'no --lupin-translucent-opacity').toBeGreaterThan(0);
      const fill = variableValue(selector, '--lupin-surface-raised');
      for (const behind of ['#000000', '#ffffff']) {
        const tint = blend(
          `#${hexChannels(fill)
            .map((c) => c.toString(16).padStart(2, '0'))
            .join('')}`,
          behind,
          opacity,
        );
        for (const text of ['--lupin-fg', '--lupin-fg-muted', '--lupin-accent']) {
          expectAtLeast(
            contrastRatio(variableValue(selector, text), tint),
            4.5,
            `${text} on the translucent surface over ${behind} in ${selector}`,
          );
        }
      }
    },
  );

  it('is a vibrant material, not a frosted slab: a deep blur, raised saturation, a real tint', () => {
    // Apple's materials read as glass because the colour behind them comes through, blurred
    // and saturated. The tint can only drop as far as the legibility test above allows (88%
    // was measured as the floor), so the vibrancy comes from a deeper blur and saturation.
    const opacity = Number.parseFloat(themeValueAnywhere('--lupin-translucent-opacity'));
    expect(opacity).toBeLessThan(90);
    expect(
      Number.parseFloat(themeValueAnywhere('--lupin-translucent-blur')),
    ).toBeGreaterThanOrEqual(24);
    const utility = utilityBody('surface-translucent');
    const saturate = /saturate\((\d+)%\)/u.exec(utility)?.[1];
    expect(Number(saturate)).toBeGreaterThanOrEqual(170);
  });

  it('publishes one ambient gradient, and only as a token', () => {
    expect(declarations).toMatch(/--lupin-gradient-ambient\s*:/);
    // The gradient is drawn from the accent and the plane, never from a literal colour.
    const value = themeValueAnywhere('--lupin-gradient-ambient');
    expect(value).toContain('var(--lupin-accent)');
    expect(value).not.toMatch(/#[0-9a-f]{3,8}\b|oklch\(\s*\d/i);
  });

  it('declares no page wash', () => {
    expect(declarations).not.toMatch(/--lupin-page-wash\s*:/);
    expect(declarations).not.toMatch(/@utility\s+bg-page-wash/);
  });

  it('keeps every plane step an opaque literal in both themes', () => {
    for (const selector of BOTH_SELECTORS) {
      for (const step of PLANE) {
        const declared = variableValue(selector, step);
        // An OKLCH literal with no alpha, or a hex one: either way a value the stylesheet
        // owns outright, rather than a `var()` or a translucent fill composited over
        // whatever is behind it.
        expect(declared, `${step} in ${selector} is not an opaque colour`).toMatch(
          /^(#[0-9a-f]{6}|oklch\(\s*[\d.]+%\s+[\d.]+\s+[\d.]+\s*\))$/i,
        );
      }
    }
  });

  it('keeps the plane neutral, so the only colour on screen is a verdict', () => {
    for (const selector of BOTH_SELECTORS) {
      for (const token of [...PLANE, '--lupin-fg', '--lupin-fg-muted', '--lupin-border']) {
        const { chroma } = oklch(variableValue(selector, token));
        expect(
          chroma,
          `${token} in ${selector} has a tint (chroma ${chroma.toFixed(4)})`,
        ).toBeLessThan(0.012);
      }
    }
  });

  it('reaches no component: nothing in either tree writes a glass or wash class', () => {
    const offenders = webSourceFiles()
      .filter((file) =>
        /\b(bg-glass|shadow-glass|bg-page-wash|backdrop-blur-glass|backdrop-saturate-glass)\b|GLASS_SURFACE_CLASSES/.test(
          file.body,
        ),
      )
      .map((file) => file.name);
    expect(offenders, 'a component still adopts the retired glass or wash').toEqual([]);
  });

  it('has a source walk that reaches both trees, so the case above cannot pass vacuously', () => {
    const names = webSourceFiles().map((file) => file.name);
    expect(names.some((name) => name.startsWith('apps/web/src/'))).toBe(true);
    expect(names.some((name) => name.startsWith('packages/ui/src/'))).toBe(true);
  });
});

/**
 * The chart palette, measured rather than chosen by eye.
 *
 * Three claims, each a different way a chart fails a reader:
 *
 *  - **Every mark is visible.** 3:1 against every plane step a chart can sit on (WCAG
 *    1.4.11, graphical objects), in both themes.
 *  - **The run states are told apart by colour alone,** with normal vision and under a
 *    deuteranopia simulation — the most common deficiency, and the one that merges a
 *    green "passed" into a red "failed". The distance is OKLab ΔE, which is
 *    perceptually uniform where a hex distance is not.
 *  - **Adjacent categorical steps are as distinct as the run states,** because a series is
 *    read by matching a line to its legend swatch.
 */
describe('the chart palette', () => {
  const PLANE = [
    '--lupin-surface-sunken',
    '--lupin-surface',
    '--lupin-surface-raised',
    '--lupin-surface-muted',
  ];
  const STATES = [
    '--lupin-chart-pass',
    '--lupin-chart-fail',
    '--lupin-chart-flaky',
    '--lupin-chart-skipped',
  ];
  const SERIES = [1, 2, 3, 4, 5, 6].map((step) => `--lupin-chart-${String(step)}`);

  /** Viénot, Brettel and Mollon's (1999) deuteranopia projection, in linear sRGB. */
  function deuteranopia([r, g, b]: [number, number, number]): [number, number, number] {
    return [0.29275 * r + 0.70725 * g, 0.29275 * r + 0.70725 * g, -0.02234 * r + 0.02234 * g + b];
  }

  function oklab([r, g, b]: [number, number, number]): [number, number, number] {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }

  function deltaE(left: string, right: string, simulate: boolean): number {
    const convert = (hex: string) => {
      const linear = linearChannels(hex);
      return oklab(simulate ? deuteranopia(linear) : linear);
    };
    const [a, b] = [convert(left), convert(right)];
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  it.each(BOTH_SELECTORS)(
    'draws every mark at 3:1 or more on every plane step, in %s',
    (selector) => {
      for (const token of [...STATES, '--lupin-chart-line', ...SERIES]) {
        for (const plane of PLANE) {
          expectAtLeast(
            contrastRatio(variableValue(selector, token), variableValue(selector, plane)),
            3,
            `${token} on ${plane} in ${selector}`,
          );
        }
      }
    },
  );

  it.each(BOTH_SELECTORS)(
    'keeps the gridline quiet — a guide, never a mark — in %s',
    (selector) => {
      const grid = variableValue(selector, '--lupin-chart-grid');
      const ratio = contrastRatio(grid, variableValue(selector, '--lupin-surface-raised'));
      expect(ratio, `the grid on the panel in ${selector}`).toBeGreaterThan(1.05);
      expect(ratio, `the grid on the panel in ${selector}`).toBeLessThan(3);
    },
  );

  it.each(BOTH_SELECTORS)(
    'tells every pair of run states apart, with and without deuteranopia, in %s',
    (selector) => {
      for (const [index, left] of STATES.entries()) {
        for (const right of STATES.slice(index + 1)) {
          const [a, b] = [variableValue(selector, left), variableValue(selector, right)];
          expect(deltaE(a, b, false), `${left} vs ${right} in ${selector}`).toBeGreaterThan(0.12);
          expect(
            deltaE(a, b, true),
            `${left} vs ${right} under deuteranopia in ${selector}`,
          ).toBeGreaterThan(0.06);
        }
      }
    },
  );

  it.each(BOTH_SELECTORS)(
    'keeps every pair of series steps apart, with and without deuteranopia, in %s',
    (selector) => {
      for (const [index, left] of SERIES.entries()) {
        for (const right of SERIES.slice(index + 1)) {
          const [a, b] = [variableValue(selector, left), variableValue(selector, right)];
          expect(deltaE(a, b, false), `${left} vs ${right} in ${selector}`).toBeGreaterThan(0.1);
          expect(
            deltaE(a, b, true),
            `${left} vs ${right} under deuteranopia in ${selector}`,
          ).toBeGreaterThan(0.04);
        }
      }
    },
  );
});

/**
 * The light plane has visible depth.
 *
 * The page and the panel on it measured 1.08:1 apart (`#f1f1f4` behind `#fbfbfd`), which
 * is a difference most displays round away — so the light theme read as one flat sheet with
 * hairlines on it. The panel now sits on a cooler page, and the decorative edge is visible
 * on white while staying below the 3:1 that would make it a mid-grey line round every box.
 */
describe('the light plane has depth', () => {
  it('separates the panel from the page by at least 1.15:1', () => {
    const ratio = contrastRatio(
      variableValue(LIGHT_SELECTOR, '--lupin-surface-raised'),
      variableValue(LIGHT_SELECTOR, '--lupin-surface-sunken'),
    );
    expect(ratio).toBeGreaterThanOrEqual(1.15);
  });

  it('draws the decorative edge visibly on white, and still below 3:1', () => {
    const ratio = contrastRatio(
      variableValue(LIGHT_SELECTOR, '--lupin-border'),
      variableValue(LIGHT_SELECTOR, '--lupin-surface'),
    );
    expect(ratio).toBeGreaterThanOrEqual(1.3);
    expect(ratio).toBeLessThan(3);
  });

  it('layers each elevation step, deepening with the step, and keeps every layer neutral', () => {
    // A single blurred shadow is what makes a popover look pasted on. Light from above
    // casts a tight contact shadow and a wide soft one at once, so each step is a stack
    // of layers, and a higher step adds layers rather than only darkening one. The
    // offsets grow with the step so a dialog sits visibly above a popover, and every
    // layer is black at some alpha — a tinted shadow is a glow, and this plane has none.
    const layers = (value: string): Array<{ y: number; alpha: number }> =>
      value.split(/,(?![^(]*\))/).map((layer) => {
        const match =
          /^\s*(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s.*rgb\(0 0 0 \/ ([\d.]+)\)\s*$/.exec(layer);
        if (match === null) throw new Error(`"${layer.trim()}" is not a neutral shadow layer`);
        return { y: Number(match[2]), alpha: Number(match[3]) };
      });
    const readings = {
      // Read to the semicolon, not the line: a layered value is wrapped across lines.
      dark: [1, 2, 3].map(
        (step) =>
          new RegExp(`--shadow-elevation-${String(step)}\\s*:\\s*([^;]+);`).exec(
            themeBlocks(),
          )?.[1] ?? '',
      ),
      light: [1, 2, 3].map((step) =>
        variableValue(LIGHT_SELECTOR, `--shadow-elevation-${String(step)}`),
      ),
    };
    for (const [theme, values] of Object.entries(readings)) {
      const steps = values.map(layers);
      for (const [index, step] of steps.entries()) {
        expect(
          step.length,
          `--shadow-elevation-${String(index + 1)} in ${theme} has ${String(step.length)} layer(s)`,
        ).toBeGreaterThanOrEqual(index + 2);
        const next = steps[index + 1];
        if (next === undefined) continue;
        expect(
          Math.max(...next.map((layer) => layer.y)),
          `elevation ${String(index + 2)} in ${theme} reaches no further than ${String(index + 1)}`,
        ).toBeGreaterThan(Math.max(...step.map((layer) => layer.y)));
      }
    }
  });

  it('softens the three elevation steps for the white plane, and only there', () => {
    const light = themeBlock(LIGHT_SELECTOR);
    for (const step of [1, 2, 3]) {
      expect(light, `--shadow-elevation-${String(step)} in the light block`).toMatch(
        new RegExp(`--shadow-elevation-${String(step)}\\s*:`),
      );
    }
    expect(themeBlock(DARK_SELECTOR)).not.toMatch(/--shadow-elevation-/);
  });
});

/**
 * Design language v2: depth and the verdict glow.
 *
 * Depth is three elevations, each an alias of a surface step `theme.test.ts` already holds to
 * contrast in every palette, so no new plane can be one the text fails on. The glow is the
 * verdict colour mixed into transparency behind the hero: at most a quarter strength, so it
 * tints the plane and never becomes a fill text has to sit on.
 */
describe('design language v2: depth and glow', () => {
  const v2Css = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), 'theme.css'),
    'utf8',
  );

  it.each([
    ['1', 'surface'],
    ['2', 'surface-raised'],
    ['3', 'surface-muted'],
  ])('elevation %s is the %s plane', (level, surface) => {
    expect(v2Css).toContain(`--color-elevation-${level}: var(--lupin-${surface});`);
  });

  it.each([
    ['go', 'success'],
    ['caution', 'warning'],
    ['no-go', 'danger'],
  ])('the %s glow is the %s colour at no more than 25%%', (verdict, tone) => {
    const match = new RegExp(
      `--color-glow-${verdict}: color-mix\\(in oklab, var\\(--lupin-${tone}\\) (\\d+)%, transparent\\);`,
    ).exec(v2Css);
    expect(match, `--color-glow-${verdict} is missing or not a mix of ${tone}`).not.toBeNull();
    expect(Number(match?.[1])).toBeLessThanOrEqual(25);
  });
});

/**
 * The premium palette (design language v4): neutral planes, one solid blue, true status hues.
 *
 * The v3 palette read as generated: a blue-grey plane, a pastel sky-blue button with a dark
 * label, a salmon red on a pink tint, an orange that also meant "failed", and blue and cyan
 * glows behind everything. Each rule below is one of those, refused.
 */
describe('the premium palette', () => {
  function themeValueAnywhere(variable: string): string {
    const escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`${escaped}\\s*:\\s*([^;]+);`).exec(themeCss);
    return match?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
  }

  const PLANE_STEPS = [
    '--lupin-surface-sunken',
    '--lupin-surface',
    '--lupin-surface-raised',
    '--lupin-surface-muted',
  ];

  it.each(BOTH_SELECTORS)('keeps every plane step neutral, not blue-grey, in %s', (selector) => {
    for (const step of PLANE_STEPS) {
      const { chroma } = oklch(variableValue(selector, step));
      expect(chroma, `${step} has chroma ${chroma.toFixed(4)} in ${selector}`).toBeLessThanOrEqual(
        0.005,
      );
    }
  });

  it.each(BOTH_SELECTORS)(
    'fills the primary button with one solid, saturated blue under a white label, in %s',
    (selector) => {
      const fill = variableValue(selector, '--lupin-primary');
      const label = variableValue(selector, '--lupin-on-primary');
      expect(oklch(label).lightness).toBeGreaterThan(0.97);
      expectAtLeast(contrastRatio(label, fill), 4.5, `the primary label in ${selector}`);
      const { hue, chroma } = oklch(fill);
      expect(hue).toBeGreaterThanOrEqual(230);
      expect(hue).toBeLessThanOrEqual(260);
      expect(chroma, 'a pastel fill reads as a placeholder').toBeGreaterThanOrEqual(0.17);
    },
  );

  it('draws the primary button flat: the gradient is one colour, the primary', () => {
    const gradient = themeValueAnywhere('--lupin-gradient-primary');
    expect(gradient).not.toContain('--lupin-accent-2');
    expect(gradient).toContain('var(--lupin-primary)');
  });

  it.each(BOTH_SELECTORS)(
    'says failed, warned and passed in calm hues: clearly coloured, never neon, in %s',
    (selector) => {
      // December 2026, after iOS: the 0.15-0.2 chroma steps read as alarm lights on the glass,
      // so status is held between a pastel floor and a neon ceiling.
      for (const token of ['--lupin-danger', '--lupin-success', '--lupin-warning']) {
        const { chroma } = oklch(variableValue(selector, token));
        const said = `${token} has chroma ${chroma.toFixed(3)} in ${selector}`;
        expect(chroma, said).toBeGreaterThanOrEqual(0.09);
        expect(chroma, said).toBeLessThanOrEqual(0.14);
      }
    },
  );

  it.each(BOTH_SELECTORS)(
    'gives "failed" one colour: the chart mark is the status red, in %s',
    (selector) => {
      const fail = oklch(variableValue(selector, '--lupin-chart-fail')).hue;
      const danger = oklch(variableValue(selector, '--lupin-danger')).hue;
      expect(Math.abs(fail - danger)).toBeLessThanOrEqual(3);
    },
  );

  it('lights the glass workspace with shared accent and information tokens', () => {
    const shell = themeValueAnywhere('--lupin-gradient-shell');
    expect(shell).toContain('var(--lupin-accent)');
    expect(shell).toContain('var(--lupin-info)');
    expect(shell).toContain('radial-gradient');
  });
});
