/** The 404 page: the site's own component, with a way home, not VitePress's default. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

for (const theme of ['light', 'dark'] as const) {
  test.describe(`404, ${theme}`, () => {
    test.use({ colorScheme: theme });
    test('renders the site not-found page with links and no axe violations', async ({ page }) => {
      await page.addInitScript((value) => {
        window.localStorage.setItem('lupin-site-theme', value);
      }, theme);
      await page.goto('/nope');
      const nf = page.locator('.lupin-not-found');
      await expect(nf).toBeVisible();
      await expect(page.locator('.NotFound')).toHaveCount(0);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(nf.locator('a[href$="/"]').first()).toBeVisible();
      await expect(nf.locator('a[href$="/guide/"]')).toBeVisible();
      await expect(nf).toContainText('search');
      const caps = await nf.evaluate((el) =>
        [...el.querySelectorAll('*')].some(
          (n) => getComputedStyle(n).textTransform === 'uppercase',
        ),
      );
      expect(caps).toBe(false);
      const results = await new AxeBuilder({ page })
        .exclude('.VPSidebarItem.collapsible > .item[role="button"]')
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });
  });
}
