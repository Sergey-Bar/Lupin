/**
 * A documentation page, built and served by `vitepress preview` (`pnpm site:e2e`).
 *
 * The guide shell is read at a phone and a desktop width in both themes: one `h1`, nothing wider
 * than the window, prose no wider than 68ch measured in the paragraph's own font, and the active
 * sidebar item in the accent. The Hebrew locale has no translated guide pages, so `/he/` is read
 * for the right-to-left nav and sidebar only.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const WIDTHS = [1440, 375] as const;
const THEMES = ['light', 'dark'] as const;

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => {
        window.localStorage.setItem('lupin-site-theme', value);
      }, theme);
    });

    for (const width of WIDTHS) {
      test(`/guide/first-verdict at ${String(width)}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/guide/first-verdict');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('h1')).toHaveCount(1);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);

        const measure = await page.evaluate(() => {
          const prose = document.querySelector('.vp-doc > div > p') as HTMLElement;
          const probe = document.createElement('span');
          probe.style.cssText = 'position:absolute;visibility:hidden;inline-size:68ch';
          prose.append(probe);
          const limit = probe.getBoundingClientRect().width;
          probe.remove();
          return { width: prose.getBoundingClientRect().width, limit };
        });
        expect(measure.width, 'paragraph width in px').toBeLessThanOrEqual(measure.limit + 0.5);

        const sizes = await page.evaluate(() => ({
          h1: parseFloat(getComputedStyle(document.querySelector('h1') as Element).fontSize),
          goal: parseFloat(
            getComputedStyle(document.querySelector('.page-journey__intro > strong') as Element)
              .fontSize,
          ),
        }));
        expect(sizes.goal, 'journey goal vs page h1, px').toBeLessThan(sizes.h1 * 0.6);

        const colours = await page.evaluate(() => {
          const active = document.querySelector(
            '.VPSidebarItem.is-active > .item .text',
          ) as HTMLElement;
          const probe = document.createElement('span');
          probe.style.color = 'var(--lupin-accent)';
          document.body.append(probe);
          const accent = getComputedStyle(probe).color;
          probe.remove();
          const group = document.querySelector('.VPSidebarItem.level-0 > .item .text');
          return {
            active: getComputedStyle(active).color,
            accent,
            groupTransform: group ? getComputedStyle(group).textTransform : 'none',
          };
        });
        expect(colours.active).toBe(colours.accent);
        expect(colours.groupTransform).toBe('none');
      });
    }
  });
}

test('/he/ nav and sidebar read right to left', async ({ page }) => {
  await page.goto('/he/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('h1')).toHaveCount(1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const theme of THEMES) {
  test.describe(`axe, ${theme}`, () => {
    test.use({ colorScheme: theme });
    for (const route of ['/guide/first-verdict', '/he/']) {
      test(`${route} has no violations`, async ({ page }) => {
        await page.addInitScript((value) => {
          window.localStorage.setItem('lupin-site-theme', value);
        }, theme);
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(route);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const results = await new AxeBuilder({ page })
          // VitePress's collapsible sidebar group header is a button holding its caret button:
          // rule nested-interactive, in markup the site cannot change.
          .exclude('.VPSidebarItem.collapsible > .item[role="button"]')
          .analyze();
        expect(
          results.violations.map((v) => ({
            id: v.id,
            nodes: v.nodes.map((n) => n.target.join(' ')),
          })),
        ).toEqual([]);
      });
    }
  });
}

test('the lead card keeps acronyms capitalised', async ({ page }) => {
  await page.goto('/guide/first-verdict');
  await expect(page.locator('.page-journey__intro p')).toHaveText('For QA engineers and SDETs');
});

async function axeViolations(page: import('@playwright/test').Page) {
  const results = await new AxeBuilder({ page })
    // VitePress's collapsible sidebar group header is a button holding its caret button:
    // rule nested-interactive, in markup the site cannot change.
    .exclude('.VPSidebarItem.collapsible > .item[role="button"]')
    .analyze();
  return results.violations.map((v) => ({
    id: v.id,
    nodes: v.nodes.map((n) => n.target.join(' ')),
  }));
}

// axe cannot drive a page with scripting off, so the server's HTML is served without its module
// scripts (the inline theme script stays): what a crawler or screen reader sees before hydration.
test('the server markup of /guide/first-verdict has no axe violations', async ({ page }) => {
  await page.route('**/guide/first-verdict', async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace(/<script type="module"[\s\S]*?<\/script>/g, '');
    await route.fulfill({ response, body: html });
  });
  await page.goto('/guide/first-verdict');
  expect(await page.locator('script[type="module"]').count(), 'module scripts').toBe(0);
  expect(await page.locator('footer').count(), 'footer elements').toBe(1);
  expect(await axeViolations(page)).toEqual([]);
});

test('after a client-side navigation there are no axe violations', async ({ page }) => {
  await page.goto('/guide/');
  await page.evaluate(() => Object.assign(window, { survivor: true }));
  await page.locator('.VPSidebar a[href$="/guide/first-verdict"]').click();
  await expect(page).toHaveURL(/first-verdict$/);
  expect(await page.evaluate(() => (window as unknown as { survivor?: boolean }).survivor)).toBe(
    true,
  );
  await expect(page.locator('.VPDocFooter')).toBeVisible();
  expect(await page.locator('footer').count(), 'footer elements').toBe(1);
  expect(await axeViolations(page)).toEqual([]);
});

test('the start-here kickers are not tracked out', async ({ page }) => {
  await page.goto('/guide/');
  await expect(page.locator('.start-here__heading > span').first()).toHaveCSS(
    'letter-spacing',
    'normal',
  );
});
