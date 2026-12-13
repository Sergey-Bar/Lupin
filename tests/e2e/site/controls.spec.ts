/**
 * The site's shared controls: the primary button's fill, one focus ring, the theme menu and the
 * `theme-color` meta. Built and served by `vitepress preview` (`pnpm site:e2e`).
 */
import { expect, test, type Page } from '@playwright/test';

const THEMES = ['light', 'dark'] as const;

async function seed(page: Page, theme: string): Promise<void> {
  await page.addInitScript(
    (value) => window.localStorage.setItem('lupin-site-theme', value),
    theme,
  );
}

const ring = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineOffset} ${s.outlineColor}`;
    });

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test('primary is filled with --lupin-primary and stays filled on hover', async ({ page }) => {
      await seed(page, theme);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      const primary = page.locator('.lupin-button.primary').first();
      const token = await page.evaluate(() => {
        const probe = document.createElement('i');
        probe.style.backgroundColor = 'var(--lupin-primary)';
        document.body.append(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      });
      const bg = () => primary.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await bg()).toBe(token);
      await primary.hover();
      await page.waitForTimeout(250);
      expect(await bg()).toBe(token);
    });

    test('one focus ring on a nav link, search and a primary button', async ({ page }) => {
      await seed(page, theme);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      const rings: string[] = [];
      for (const selector of [
        '.VPNavBarMenuLink',
        '.VPNavBarSearch button',
        '.lupin-button.primary',
      ]) {
        // A key press first, so the focus is a keyboard one; then focus the control itself,
        // because WebKit's Tab skips links by default (Safari's setting) and the primary is one.
        await page.keyboard.press('Shift');
        await page.locator(selector).first().focus();
        rings.push(await ring(page, selector));
      }
      expect(rings[0]).toContain('solid 2px');
      expect(new Set(rings).size, rings.join(' | ')).toBe(1);
    });

    test('theme-color meta equals the chrome background', async ({ page }) => {
      await seed(page, theme);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/guide/first-verdict');
      const result = await page.evaluate(() => {
        // A canvas pixel turns any CSS colour, oklch included, into comparable rgb.
        const rgb = (css: string) => {
          const context = document.createElement('canvas').getContext('2d')!;
          context.fillStyle = css;
          context.fillRect(0, 0, 1, 1);
          return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const meta = document.querySelector('meta[name="theme-color"]:not([media])');
        // The bar itself is translucent; its tint is the token the meta names.
        const token = getComputedStyle(document.documentElement)
          .getPropertyValue('--lupin-surface-raised')
          .trim();
        return { content: rgb(meta?.getAttribute('content') ?? ''), chrome: rgb(token) };
      });
      expect(result.content).toEqual(result.chrome);
    });
  });
}

test('the theme menu sets each value and the page follows', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const trigger = page.getByTestId('site-theme-toggle');
  for (const [name, stored, dark] of [
    ['Dark', 'dark', true],
    ['Light', 'light', false],
    ['System', 'system', false],
  ] as const) {
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('menuitemradio', { name }).click();
    expect(await page.evaluate(() => localStorage.getItem('lupin-site-theme'))).toBe(stored);
    await expect(page.locator('html')).toHaveAttribute('data-theme', dark ? 'dark' : 'light');
  }
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio').nth(0)).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => localStorage.getItem('lupin-site-theme'))).not.toBeNull();
});

test('the meta follows the picker', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const trigger = page.getByTestId('site-theme-toggle');
  const meta = () =>
    page.evaluate(() =>
      document.querySelector('meta[name="theme-color"]:not([media])')?.getAttribute('content'),
    );
  await trigger.click();
  await page.getByRole('menuitemradio', { name: 'Light' }).click();
  const light = await meta();
  await trigger.click();
  await page.getByRole('menuitemradio', { name: 'Dark' }).click();
  expect(await meta()).not.toBe(light);
});
