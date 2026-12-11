/**
 * The documentation site's home, built and served by `vitepress preview` (`pnpm site:e2e`).
 *
 * One component draws every locale's home, so English and the two right-to-left locales are
 * read at a phone, a tablet and a desktop width, in both themes: one `h1`, nothing wider than
 * the window, one solid primary button, every product shot loaded in the reader's theme, and
 * the arrows turned round where the line reads right to left.
 */
import { expect, test, type Page } from '@playwright/test';

const ROUTES = ['/', '/he/', '/ar/'] as const;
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
          if (route !== '/') await expect(html).toHaveAttribute('dir', 'rtl');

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

          const images = page.locator('main img');
          await expect(images).toHaveCount(3);
          for (const image of await images.all()) {
            await image.scrollIntoViewIfNeeded();
            await expect
              .poll(() =>
                image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
              )
              .toBeGreaterThan(0);
            expect(await image.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain(
              `-${theme}.png`,
            );
          }

          const arrow = page.locator('.lupin-hero .lupin-button.primary .lupin-arrow');
          const transform = await arrow.evaluate((element) => getComputedStyle(element).transform);
          expect(transform).toBe(route === '/' ? 'none' : 'matrix(-1, 0, 0, 1, 0, 0)');
        });
      }
    }
  });
}

// The site's picker can disagree with the system. The shots follow the picker once the page is
// mounted, so this fails if `ProductShot.vue` stops swapping on `isDark`.
test.describe('a stored light theme on a dark system', () => {
  test.use({ colorScheme: 'dark' });
  test('shows the light shots', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('lupin-site-theme', 'light');
    });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const images = page.locator('main img');
    await expect(images).toHaveCount(3);
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.currentSrc))
        .toMatch(/-light\.png$/);
    }
  });
});

test('copying the same command twice announces it twice', async ({ page, context }) => {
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
