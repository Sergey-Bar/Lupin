import { defineConfig, devices } from '@playwright/test';

/**
 * The documentation site's own Playwright runs, kept out of `playwright.config.ts` on purpose:
 * that file throws without `DATABASE_URL` and boots the API, the web server and a database,
 * while `site-shots` photographs an app somebody already started and seeded (`pnpm dev`, then
 * `pnpm demo`). The one `webServer` is the docs' own build under `vitepress preview`, for the
 * `site` project (`pnpm site:e2e`); a config's servers start for every project, so a shots run
 * pays one docs build too, and leaves the app on 5173 alone.
 *
 * It refuses a non-loopback address for the same reason the demo does: it reads a local
 * install, and nothing it does belongs on anyone else's.
 */
const SHOTS_URL = process.env['LUPIN_SHOTS_URL'] ?? 'http://127.0.0.1:5173';
const shotsHost = new URL(SHOTS_URL).hostname;
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(shotsHost)) {
  throw new Error(`site-shots captures only a loopback app, not ${SHOTS_URL}.`);
}

const SITE_PORT = 5190;

export default defineConfig({
  testDir: './tests/e2e',
  webServer: {
    command: `pnpm --filter @lupin/docs build && pnpm --filter @lupin/docs exec vitepress preview . --port ${String(SITE_PORT)} --strictPort`,
    port: SITE_PORT,
    // The Pages workflow sets a /<repo>/ base; this run serves the site at the root.
    env: { SITE_BASE: '/' },
    reuseExistingServer: !process.env['CI'],
    timeout: 300_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  projects: [
    {
      name: 'site-shots',
      testMatch: '**/site-shots/capture.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: SHOTS_URL,
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
        reducedMotion: 'reduce',
      },
    },
    {
      name: 'site',
      testMatch: '**/e2e/site/**/*.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${String(SITE_PORT)}` },
    },
    // The same specs in the other two engines (`pnpm site:e2e:engines`); not in `site:e2e`.
    {
      name: 'site-firefox',
      testMatch: '**/e2e/site/**/*.spec.ts',
      use: { ...devices['Desktop Firefox'], baseURL: `http://localhost:${String(SITE_PORT)}` },
    },
    {
      name: 'site-webkit',
      testMatch: '**/e2e/site/**/*.spec.ts',
      use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${String(SITE_PORT)}` },
    },
  ],
});
