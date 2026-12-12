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

/** Resolve any CSS colour (oklab, color-mix, var) to [r, g, b, a] through a 1px canvas. */
async function paintOf(page: import('@playwright/test').Page, selector: string, prop: string) {
  return page.evaluate(
    ({ selector, prop }) => {
      const el = document.querySelector(selector) as HTMLElement;
      const value = getComputedStyle(el)[prop as 'color'];
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    },
    { selector, prop },
  );
}
const luminance = ([r, g, b]: number[]) =>
  [r, g, b].reduce((sum, c, i) => {
    const s = (c as number) / 255;
    const lin = s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    return sum + lin * [0.2126, 0.7152, 0.0722][i]!;
  }, 0);
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

for (const theme of THEMES) {
  test.describe(`guide design polish, ${theme}`, () => {
    test.use({ colorScheme: theme });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => {
        window.localStorage.setItem('lupin-site-theme', value);
      }, theme);
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    for (const route of ['/guide/', '/guide/concepts']) {
      test(`${route} has at most one solid accent control`, async ({ page }) => {
        await page.goto(route);
        const solid = await page.evaluate(() => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = 'var(--lupin-accent)';
          document.body.append(probe);
          const accent = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return [...document.querySelectorAll('a, button, [role="button"]')]
            .filter((el) => getComputedStyle(el).backgroundColor === accent)
            .map((el) => `${el.tagName}.${el.className}`);
        });
        expect(solid.length, solid.join(', ')).toBeLessThanOrEqual(1);
      });
    }

    for (const route of ['/guide/concepts', '/guide/first-verdict', '/guide/']) {
      test(`${route} h1 is larger than every h2 and h3`, async ({ page }) => {
        await page.goto(route);
        const sizes = await page.evaluate(() => {
          const px = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
          return {
            h1: px(document.querySelector('.VPDoc h1')!),
            others: [...document.querySelectorAll('.VPDoc h2, .VPDoc h3')].map(
              (el) => `${el.textContent}:${String(px(el))}`,
            ),
            max: Math.max(...[...document.querySelectorAll('.VPDoc h2, .VPDoc h3')].map(px)),
          };
        });
        expect(sizes.max, sizes.others.join(' | ')).toBeLessThan(sizes.h1);
      });
    }

    test('guide eyebrows are sentence case at the app eyebrow size', async ({ page }) => {
      const found: string[] = [];
      for (const route of ['/guide/', '/guide/concepts']) {
        await page.goto(route);
        const rows = await page.evaluate(() =>
          [
            '.start-here__heading > span',
            '.start-here__intro > span',
            '.start-here__outcome > span',
            '.guide-hub__card > span',
            '.story__header > span',
            '.story__explanation > span',
            '.story__example-label',
            '.story__screenshot figcaption span',
            '.run-lab__intro > span',
            '.concept-comparison > div > span',
          ].flatMap((sel) =>
            [...document.querySelectorAll(sel)].map((el) => {
              const cs = getComputedStyle(el);
              const text = el.textContent ?? '';
              return {
                sel,
                text,
                caps:
                  cs.textTransform !== 'none' ||
                  (/[A-Z]{2}/.test(text) && text === text.toUpperCase()),
                size: parseFloat(cs.fontSize),
                weight: cs.fontWeight,
                tracking: cs.letterSpacing,
              };
            }),
          ),
        );
        expect(rows.length, route).toBeGreaterThan(0);
        for (const r of rows) {
          if (r.caps || r.size < 12 || r.weight === '600' || r.weight === '700') {
            found.push(`${route} ${r.sel} "${r.text}" ${String(r.size)}px w${r.weight}`);
          }
        }
      }
      expect(found).toEqual([]);
    });

    test('a collapsed details block is not a grey slab', async ({ page }) => {
      await page.goto('/guide/concepts');
      const surface = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--lupin-surface)';
        document.body.append(probe);
        const bg = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return bg;
      });
      await expect(page.locator('.vp-doc .custom-block.details').first()).toHaveCSS(
        'background-color',
        surface,
      );
    });

    test('journey step buttons are legible and use the shared arrival', async ({ page }) => {
      await page.goto('/guide/install');
      const steps = '.page-journey__steps button:not([aria-pressed="true"])';
      const text = await paintOf(page, steps, 'color');
      const card = await paintOf(page, '.page-journey', 'backgroundColor');
      expect(contrast(text, card)).toBeGreaterThanOrEqual(3);
      expect((await paintOf(page, steps, 'backgroundColor'))[3], 'idle step is transparent').toBe(
        0,
      );
      await page.locator(steps).first().hover();
      await expect
        .poll(async () => (await paintOf(page, steps, 'backgroundColor'))[3], 'hover paints')
        .toBeGreaterThan(0);
      await expect(page.locator('.page-journey__detail p')).not.toHaveCSS(
        'animation-name',
        'journey-enter',
      );
      await expect(page.locator('.page-journey__detail p')).toHaveCSS(
        'animation-name',
        'lupin-enter',
      );
    });
  });
}
