import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

/**
 * Runs axe-core in Chromium and writes its normal result document.
 *
 * axe-core is a library, not a runner. `@axe-core/cli` needs a chromedriver matched to the
 * browser, and the Playwright image ships the browser without one; this script drives the
 * browser the image already has and hands axe the page, which is the same scan without a
 * second binary to keep in step.
 */
const require = createRequire(import.meta.url);
const executablePath = process.env.CHROME_PATH;
if (executablePath === undefined || executablePath === '') {
  throw new Error('CHROME_PATH must name the Chromium binary the image carries');
}
const browser = await chromium.launch({
  executablePath,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage();
  await page.goto(process.env.TARGET_URL ?? 'http://127.0.0.1:8080/index.html');
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const result = await page.evaluate(() => globalThis.axe.run(document));
  writeFileSync('/out/axe.json', `${JSON.stringify([{ url: page.url(), ...result }], null, 2)}\n`);
} finally {
  await browser.close();
}
