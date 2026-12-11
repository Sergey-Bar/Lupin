/**
 * The documentation site's home, built and served by `vitepress preview` (`pnpm site:e2e`).
 *
 * One component draws every locale's home, so English and the two right-to-left locales are
 * read at a phone, a tablet and a desktop width, in both themes: one `h1`, nothing wider than
 * the window, one solid primary button, every product shot loaded in the reader's theme, and
 * the arrows turned round where the line reads right to left.
 */
import { expect, test } from '@playwright/test';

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
