import { defineConfig, devices } from '@playwright/test';

/**
 * The documentation site's own Playwright runs, kept out of `playwright.config.ts` on purpose:
 * that file throws without `DATABASE_URL` and boots the API, the web server and a database,
 * while `site-shots` photographs an app somebody already started and seeded (`pnpm dev`, then
 * `pnpm demo`). So there is no `webServer` here.
 *
 * It refuses a non-loopback address for the same reason the demo does: it reads a local
 * install, and nothing it does belongs on anyone else's.
 */
const SHOTS_URL = process.env['LUPIN_SHOTS_URL'] ?? 'http://127.0.0.1:5173';
const shotsHost = new URL(SHOTS_URL).hostname;
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(shotsHost)) {
  throw new Error(`site-shots captures only a loopback app, not ${SHOTS_URL}.`);
}

export default defineConfig({
  testDir: './tests/e2e',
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
  ],
});
