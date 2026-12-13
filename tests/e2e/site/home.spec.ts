/**
 * The documentation site's home, built and served by `vitepress preview` (`pnpm site:e2e`).
 *
 * The home is read at a phone, a tablet and a desktop width, in both themes: one `h1`, nothing wider than
 * the window, one solid primary button, every product shot loaded in the reader's theme, and
 * the arrow left as drawn.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const ROUTES = ['/'] as const;
const WIDTHS = [375, 768, 1440] as const;
const THEMES = ['light', 'dark'] as const;

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => {
        window.localStorage.setItem('lupin-site-theme', value);
      }, theme);
    });

    for (const route of ROUTES) {
      for (const width of WIDTHS) {
        test(`${route} at ${String(width)}px`, async ({ page }) => {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(route);
          const html = page.locator('html');
          await expect(html).toHaveAttribute('data-theme', theme);
          await expect(page.locator('h1')).toHaveCount(1);
          await expect(html).toHaveAttribute('dir', 'ltr');

          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);

          // A solid primary is the accent fill; count every control that has it, not a class.
          const primaries = await page.evaluate(() => {
            const accent = getComputedStyle(
              document.querySelector('.lupin-button.primary') ?? document.body,
            ).backgroundColor;
            return [...document.querySelectorAll('a, button')].filter(
              (element) =>
                (element as HTMLElement).offsetParent !== null &&
                getComputedStyle(element).backgroundColor === accent,
            ).length;
          });
          expect(primaries, 'solid primary buttons').toBe(1);

          const images = page.locator('main img:visible');
          await expect(images).toHaveCount(3);
          for (const image of await images.all()) {
            await image.scrollIntoViewIfNeeded();
            await expect
              .poll(() =>
                image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
              )
              .toBeGreaterThan(0);
            // The large shot or its phone-size (`-sm`) variant, in this theme.
            expect(await image.evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(
              new RegExp(`-${theme}(?:-sm)?\\.png$`, 'u'),
            );
          }
        });
      }
    }
  });
}

// The site's picker can disagree with the system. The shots follow the picker once the page is
// mounted, so this fails if `ProductShot.vue` stops swapping on `isDark`.
test.describe('a stored light theme on a dark system', () => {
  test.use({ colorScheme: 'dark' });
  test("requests only the stored theme's shots", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('lupin-site-theme', 'light');
    });
    const requested: string[] = [];
    page.on('request', (request) => {
      if (/\/shots\/.+\.png$/u.test(request.url())) requested.push(request.url());
    });
    await page.goto('/');
    for (const image of await page.locator('main img:visible').all()) {
      await image.scrollIntoViewIfNeeded();
    }
    await page.waitForLoadState('networkidle');
    expect(requested.length).toBeGreaterThan(0);
    expect(requested.filter((url) => url.includes('-dark'))).toEqual([]);
  });

  test('shows the light shots', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('lupin-site-theme', 'light');
    });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const images = page.locator('main img:visible');
    await expect(images).toHaveCount(3);
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.currentSrc))
        .toMatch(/-light(?:-sm)?\.png$/u);
    }
  });
});

test('copying the same command twice announces it twice', async ({
  page,
  context,
  browserName,
}) => {
  // Only Chromium has these permission names; the click is a user gesture in the other engines.
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const region = page.locator('#get-started [aria-live="polite"]');
  await region.evaluate((element) => {
    const record: string[] = [];
    Object.assign(window, { announced: record });
    new MutationObserver(() => {
      const text = element.textContent?.trim() ?? '';
      if (text !== '') record.push(text);
    }).observe(element, { childList: true, characterData: true, subtree: true });
  });
  const announced = () =>
    page.evaluate(() => (window as unknown as { announced: string[] }).announced.length);
  const button = page.getByRole('button', { name: 'Copy the Start Lupin command' });
  await button.click();
  await expect.poll(announced).toBe(1);
  await button.click();
  await expect.poll(announced).toBe(2);
});

const revealed = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-reveal]')].map((section) => ({
      revealed: section.hasAttribute('data-revealed'),
      opacity: getComputedStyle(section).opacity,
    })),
  );

async function expectEverySectionRevealed(page: Page): Promise<void> {
  // Read the way a person does, a screen at a time: a jump skips the sections between.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    window.scrollTo(0, document.body.scrollHeight);
  });
  await expect
    .poll(async () => (await revealed(page)).every((s) => s.revealed && s.opacity === '1'))
    .toBe(true);
}

/** After hydration the last section, far below the fold, is hidden and not yet revealed. */
async function expectClosingHidden(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveClass(/js-reveal/);
  const closing = page.locator('[data-reveal]').last();
  await expect(closing).not.toHaveAttribute('data-revealed', '');
  expect(await closing.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
}

test('each section reveals once it has scrolled into view', async ({ page }) => {
  await page.goto('/');
  expect(await revealed(page)).toHaveLength(4);
  await expectClosingHidden(page);
  await expectEverySectionRevealed(page);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('shows every section on load, without scrolling', async ({ page }) => {
    await page.goto('/');
    // `revealOnce` marks everything revealed at mount under reduced motion: wait for hydration.
    await expect.poll(async () => (await revealed(page)).every((s) => s.revealed)).toBe(true);
    const sections = await revealed(page);
    expect(sections).toHaveLength(4);
    expect(sections.every((s) => s.opacity === '1')).toBe(true);
    await expect(page.locator('html')).not.toHaveClass(/js-reveal/);
  });
});

test('the home reveals again after navigating away and back', async ({ page }) => {
  await page.goto('/');
  await expectEverySectionRevealed(page);
  await page.locator('a[href$="/guide/"]').first().click();
  await expect(page).toHaveURL(/\/guide\/$/);
  await expect(page.locator('[data-reveal]')).toHaveCount(0);
  await page.locator('a.VPSocialLink, .VPNavBarTitle a').first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('[data-reveal]')).toHaveCount(4);
  await expectClosingHidden(page);
  await expectEverySectionRevealed(page);
});

test.describe('nothing stored, system dark', () => {
  test.use({ colorScheme: 'dark' });
  test('the page is dark at domcontentloaded, before the picker mounts', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  });
});

// Reduced motion shows every section, so contrast is measured on visible content, not on the
// opacity-0 sections that reveal on scroll.
for (const theme of THEMES) {
  for (const route of ['/'] as const) {
    test.describe(`axe, ${theme}`, () => {
      test.use({ colorScheme: theme, reducedMotion: 'reduce' });
      test(`${route} has no violations`, async ({ page }) => {
        await page.addInitScript((value) => {
          window.localStorage.setItem('lupin-site-theme', value);
        }, theme);
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(route);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect.poll(async () => (await revealed(page)).every((s) => s.revealed)).toBe(true);
        const results = await new AxeBuilder({ page }).analyze();
        expect(
          results.violations.map((v) => ({
            id: v.id,
            nodes: v.nodes.map((n) => n.target.join(' ')),
          })),
        ).toEqual([]);
      });
    });
  }
}

// Measured, not budgeted: the ceilings only catch a gross regression. The numbers ride along as
// annotations; `rendering-budget.json` stays the one budget authority.
for (const width of [1440, 375] as const) {
  test.describe('paint, dark', () => {
    test.use({ colorScheme: 'dark' });
    test(`the home's LCP and CLS at ${String(width)}px`, async ({ page }, testInfo) => {
      await page.addInitScript(() => {
        window.localStorage.setItem('lupin-site-theme', 'dark');
        const w = window as unknown as { __cls: number; __shifts: unknown[] };
        w.__cls = 0;
        w.__shifts = [];
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as Array<{
            value: number;
            hadRecentInput: boolean;
            sources?: Array<{ node?: Element }>;
          }>) {
            if (e.hadRecentInput) continue;
            w.__cls += e.value;
            w.__shifts.push({
              value: e.value,
              nodes: (e.sources ?? []).map((s) => (s.node as Element | undefined)?.className),
            });
          }
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.setViewportSize({ width, height: 900 });
      // A fresh Chromium paints its first page ~2s late whatever the page is (measured on /guide/
      // too): that is the browser starting, not the site. Let it finish before measuring.
      await page.goto('/guide/');
      await page.waitForTimeout(2500);
      await page.goto('/', { waitUntil: 'load' });
      await expect(page.locator('html')).toHaveClass(/js-reveal/);
      await page.waitForTimeout(1000);
      // The last LCP candidate, read before the scroll below ends the measurement.
      const lcp = await page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            new PerformanceObserver((list) => {
              resolve(list.getEntries().at(-1)?.startTime ?? 0);
            }).observe({ type: 'largest-contentful-paint', buffered: true });
          }),
      );
      await expectEverySectionRevealed(page);
      await page.waitForTimeout(500);
      const m = await page.evaluate(() => {
        const w = window as unknown as { __cls: number; __shifts: unknown[] };
        return { cls: w.__cls, shifts: w.__shifts };
      });
      testInfo.annotations.push(
        { type: 'LCP ms', description: lcp.toFixed(0) },
        { type: 'CLS', description: m.cls.toFixed(4) },
        { type: 'shifts', description: JSON.stringify(m.shifts) },
      );
      expect(lcp, 'LCP in ms').toBeLessThan(4000);
      expect(m.cls, `CLS ${JSON.stringify(m.shifts)}`).toBeLessThan(0.1);
    });
  });
}

// VitePress adds `home` to the nav bar only after hydration, so until then the nav's copy of the
// primary was a second solid accent button, at first paint and under axe (white on near-white).
test.describe('before hydration', () => {
  test.use({ javaScriptEnabled: false });
  test('the nav link is outlined, not a second solid primary', async ({ page }) => {
    await page.goto('/');
    const nav = page.locator('.VPNavBarMenuLink').last();
    await expect(nav).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });
});

test('at a phone width every command is whole, not scrolled', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.lupin-command pre')]
      .filter((pre) => pre.scrollWidth > pre.clientWidth)
      .map((pre) => pre.textContent),
  );
  expect(clipped).toEqual([]);
});

test('no product shot is fetched at high priority, and each waits until it is near', async ({
  page,
}) => {
  await page.goto('/');
  const shots = await page.locator('main img:visible').evaluateAll((images) =>
    images.map((img) => ({
      priority: img.getAttribute('fetchpriority'),
      loading: img.getAttribute('loading'),
    })),
  );
  expect(shots).toHaveLength(3);
  for (const shot of shots) expect(shot).toEqual({ priority: null, loading: 'lazy' });
});

test('at a phone width a step stacks over its command and Copy keeps its own height', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const step = page.locator('.lupin-quickstart li').first();
  const tracks = await step.evaluate((li) => getComputedStyle(li).gridTemplateColumns.split(' '));
  expect(tracks).toHaveLength(1);
  await expect(page.locator('.lupin-command').first()).toHaveCSS('align-items', 'start');
});

test('a deep link to a section never blinks it to transparent when reveal starts', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const seen: number[] = [];
    (window as unknown as { __opacities: number[] }).__opacities = seen;
    const sample = (): void => {
      const section = document.getElementById('how-it-works');
      if (section) seen.push(Number(getComputedStyle(section).opacity));
    };
    new MutationObserver(() => {
      if (!document.documentElement.classList.contains('js-reveal')) return;
      sample();
      let frames = 0;
      const tick = (): void => {
        sample();
        if (++frames < 40) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }).observe(document, { attributes: true, attributeFilter: ['class'], subtree: true });
  });
  await page.goto('/#how-it-works');
  await expect(page.locator('html')).toHaveClass(/js-reveal/);
  await page.waitForTimeout(1000);
  const seen = await page.evaluate(
    () => (window as unknown as { __opacities: number[] }).__opacities,
  );
  expect(seen.length).toBeGreaterThan(0);
  expect(Math.min(...seen)).toBe(1);
});

test('printing shows every section, whatever has scrolled into view', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/js-reveal/);
  await page.emulateMedia({ media: 'print' });
  const opacities = await page
    .locator('[data-reveal]')
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
  expect(opacities.length).toBeGreaterThan(0);
  expect(new Set(opacities)).toEqual(new Set(['1']));
});

test('the hero glow is full bleed and square, with no rounded notch at the window edge', async ({
  page,
}) => {
  await page.goto('/');
  const radius = await page
    .locator('.lupin-hero')
    .evaluate((el) => getComputedStyle(el, '::before').borderRadius);
  expect(radius).toBe('0px');
});

test('a link to a retired translated home lands on the English home, not a 404', async ({
  page,
}) => {
  for (const locale of ['he', 'zht']) {
    await page.goto(`/${locale}/`);
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    await expect(page.locator('.lupin-hero h1')).toBeVisible();
  }
});

test('the status band matches the app Hero, and the home keeps one composition width at 2560', async ({
  page,
}) => {
  await page.setViewportSize({ width: 2560, height: 1200 });
  await page.goto('/');
  const measured = await page.evaluate(() => {
    const px = (selector: string, property: string): string =>
      getComputedStyle(document.querySelector(selector) as Element).getPropertyValue(property);
    const box = (selector: string): DOMRect =>
      (document.querySelector(selector) as Element).getBoundingClientRect();
    const band = box('.lupin-band');
    const facts = box('.lupin-band-facts');
    return {
      bandRadius: px('.lupin-band', 'border-radius'),
      factsRadius: px('.lupin-band-facts', 'border-radius'),
      mark: px('.lupin-band-mark', 'width'),
      factsShare: facts.width / band.width,
      copyStart: box('.lupin-hero-copy').left,
      bandEnd: band.right,
      sectionWidth: box('.lupin-section').width,
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    };
  });
  expect(measured.bandRadius).toBe('16px');
  expect(measured.factsRadius).toBe('8px');
  expect(measured.mark).toBe('8px');
  expect(measured.factsShare, 'facts box hugs its content').toBeLessThan(0.7);
  expect(measured.sectionWidth).toBeLessThanOrEqual(88 * measured.rem + 1);
  expect(
    measured.bandEnd - measured.copyStart,
    'hero copy and band share the composition',
  ).toBeLessThanOrEqual(88 * measured.rem + 1);
});

test('the product scenes read in DOM order', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const sides = await page.evaluate(() =>
    [...document.querySelectorAll('.lupin-scene')].map((scene) => {
      const copy = scene.querySelector('.lupin-scene-copy') as Element;
      const shot = scene.querySelector('.lupin-shot, img') as Element;
      return copy.getBoundingClientRect().left < shot.getBoundingClientRect().left;
    }),
  );
  expect(sides).toEqual([true, true, true]);
});

test('the steps, the commands and the honest note sit on panes like the app, not between rules', async ({
  page,
}) => {
  await page.goto('/');
  const panels = await page.evaluate(() => {
    const panelRadius = getComputedStyle(document.documentElement)
      .getPropertyValue('--radius-2xl')
      .trim();
    const probe = document.createElement('div');
    probe.style.borderRadius = panelRadius;
    document.body.append(probe);
    const expected = getComputedStyle(probe).borderRadius;
    probe.remove();
    const read = (element: Element) => {
      const style = getComputedStyle(element);
      return {
        radius: style.borderTopLeftRadius === expected,
        edge: style.borderTopWidth === '1px',
        filled: style.backgroundColor !== 'rgba(0, 0, 0, 0)',
      };
    };
    return {
      steps: [...document.querySelectorAll('.lupin-steps > li')].map(read),
      commands: read(document.querySelector('.lupin-quickstart') as Element),
      honest: read(document.querySelector('.lupin-honest-panel') ?? document.body),
      rules: [...document.querySelectorAll('.lupin-section')].map(
        (section) => getComputedStyle(section).borderBottomWidth,
      ),
    };
  });
  const panel = { radius: true, edge: true, filled: true };
  expect(panels.steps).toEqual([panel, panel, panel]);
  expect(panels.commands).toEqual(panel);
  expect(panels.honest).toEqual(panel);
  expect(new Set(panels.rules)).toEqual(new Set(['0px']));
});
