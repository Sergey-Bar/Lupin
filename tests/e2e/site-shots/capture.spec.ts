/**
 * The product shots on the documentation site's home page, captured from the running app.
 *
 * Run by hand (`pnpm site:shots`, tier `never-in-ci`) against an app that is already up and
 * seeded: `pnpm dev`, then `pnpm demo`. It writes twelve PNGs (each scene and theme at 2x, and at 1x as `-sm`) and `manifest.json` into
 * `site/public/shots/`, and `site/tests/site-shots.test.mjs` holds them to size, dimensions and
 * the manifest. The shots are of the product as it is at `appCommit`, never a mock-up.
 *
 * A capture is refused, not taken, when the route is still loading or shows an error: a
 * picture of a skeleton on the home page would be a claim about a product that is broken.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { format } from 'prettier';
import { DEMO_BRANCH, DEMO_COMMIT, DEMO_SLUG } from '../../../scripts/lib/demo.mjs';

const OUT = path.resolve(import.meta.dirname, '../../../site/public/shots');
/** The reporter's own scanner fixtures: real SARIF, jscpd, Lighthouse and Scorecard output. */
const HEALTH_FIXTURES = path.resolve(
  import.meta.dirname,
  '../../../packages/reporter/src/adapters/fixtures/health',
);
const THEMES = ['light', 'dark'] as const;
// `ready` is text the scene shows once its data is in: every other check passes on a blank page.
const SCENES = [
  { id: 'verdict', route: '/dashboard/now', ready: 'Release readiness' },
  { id: 'tests', route: '/dashboard/insights', ready: 'Flaky' },
  { id: 'health', route: '/dashboard/repo/:projectId/overview', ready: 'Software delivery (DORA)' },
] as const;

test.describe.configure({ mode: 'serial' });

let projectId = '';

test.beforeAll(async ({ request }) => {
  // The demo prints its project id; reading it back by slug keeps the id out of this file.
  const response = await request.get('/api/v1/projects');
  expect(response.ok(), `GET /api/v1/projects answered ${String(response.status())}`).toBe(true);
  const body = (await response.json()) as { projects?: Array<{ id?: string; slug?: string }> };
  projectId = body.projects?.find((project) => project.slug === DEMO_SLUG)?.id ?? '';
  expect(projectId, `no "${DEMO_SLUG}" project: run pnpm demo first`).not.toBe('');

  // The demo sends test runs only, so Health would read "Not measured" everywhere. These go
  // through the door `lupin upload` uses, on the demo's branch and commit.
  for (const name of readdirSync(HEALTH_FIXTURES)) {
    const format = name.endsWith('.sarif') ? 'sarif' : name.replace(/(-report)?\.json$/u, '');
    const query = new URLSearchParams({ format, branch: DEMO_BRANCH, commit: DEMO_COMMIT });
    const uploaded = await request.post(
      `/api/v1/projects/${encodeURIComponent(projectId)}/health/reports?${query.toString()}`,
      {
        headers: { 'content-type': 'application/octet-stream' },
        data: readFileSync(path.join(HEALTH_FIXTURES, name)),
      },
    );
    expect(uploaded.ok(), `${name} as ${format}: ${await uploaded.text()}`).toBe(true);
  }

  // A scene that left the manifest leaves no image behind.
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
});

/** Network quiet, nothing busy, fonts in, and no skeleton, error or toast in the frame. */
async function settle(page: Page, ready: string): Promise<void> {
  await expect(page.getByText(ready, { exact: true }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // `Skeleton` is the only `animate-pulse` in the product; `role="alert"` is every error panel.
  await expect(page.locator('.animate-pulse:visible')).toHaveCount(0);
  await expect(page.locator('[role="alert"]:visible')).toHaveCount(0);
  await expect(page.getByText(/^Could not read/)).toHaveCount(0);
  await page.addStyleTag({ content: '[data-testid="toast"] { display: none !important; }' });
}

/**
 * The frame is a fixed 1440x900, so the page's scroll area ends wherever the content happens to
 * be. A card cut mid-text at that edge reads as a broken page, so whatever crosses it is hidden
 * (`opacity`, so nothing moves and no child can opt back in): a block that holds a whole card is opened and its whole cards
 * kept, and a block with no whole card, heading and all, goes.
 */
async function endOnABoundary(page: Page): Promise<void> {
  await page.evaluate(() => {
    // The page's own scroller, which sits inside <main> and clips above the command bar.
    const scrollers = [...document.querySelectorAll('main, main *')].filter(
      (element) =>
        /auto|scroll/u.test(getComputedStyle(element).overflowY) &&
        element.scrollHeight > element.clientHeight + 1,
    );
    const root = scrollers.sort((a, b) => b.clientHeight - a.clientHeight)[0];
    if (root === undefined) return;
    const edge = root.getBoundingClientRect().bottom;
    const isCard = (element: Element): boolean => {
      const style = getComputedStyle(element);
      const painted =
        parseFloat(style.borderTopWidth) > 0 ||
        !/rgba\(.*, 0\)$|transparent/u.test(style.backgroundColor);
      return (
        painted &&
        parseFloat(style.borderTopLeftRadius) > 0 &&
        element.getBoundingClientRect().width > 200
      );
    };
    const crosses = (element: Element): boolean => {
      const box = element.getBoundingClientRect();
      return box.top < edge && box.bottom > edge;
    };
    const trim = (element: Element): void => {
      for (const child of element.children) {
        // A whole card is kept whole, even when something inside it overflows (a chart's tooltip).
        if (isCard(child) && child.getBoundingClientRect().bottom <= edge) continue;
        const nodes = [child, ...child.querySelectorAll('*')];
        if (!nodes.some(crosses)) continue;
        const keeps = nodes.some(
          (node) => isCard(node) && node.getBoundingClientRect().bottom <= edge,
        );
        if (keeps) trim(child);
        else (child as HTMLElement).style.opacity = '0';
      }
    };
    trim(root);
  });
}

for (const theme of THEMES) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme });

    for (const scene of SCENES) {
      test(`${scene.id} in ${theme}`, async ({ page }) => {
        await page.addInitScript((value) => {
          localStorage.setItem('lupin-theme', value);
          localStorage.removeItem('lupin-palette');
        }, theme);
        await page.goto(scene.route.replace(':projectId', encodeURIComponent(projectId)));
        await settle(page, scene.ready);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await endOnABoundary(page);
        await page.screenshot({ path: path.join(OUT, `${scene.id}-${theme}.png`) });
        // The same frame at 1x CSS pixels, the `srcset` candidate a phone downloads.
        await page.screenshot({
          path: path.join(OUT, `${scene.id}-${theme}-sm.png`),
          scale: 'css',
        });
      });
    }
  });
}

test('the manifest names the commit and the scenes', async () => {
  const appCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const manifest = {
    appCommit,
    capturedAt: new Date().toISOString(),
    shots: SCENES.map((scene) => ({
      id: scene.id,
      route: scene.route,
      themes: [...THEMES],
      sm: true,
    })),
  };
  // Formatted as the pre-commit hook checks it, so a fresh capture commits without a rewrite.
  const json = await format(JSON.stringify(manifest), { parser: 'json' });
  writeFileSync(path.join(OUT, 'manifest.json'), json);
});
