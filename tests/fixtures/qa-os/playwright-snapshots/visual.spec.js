const { expect, test } = require('@playwright/test');

test('the heading renders', async ({ page }) => {
  await page.setContent('<h1>Lupin</h1>');
  await expect(page.locator('h1')).toHaveScreenshot('lupin.png', { maxDiffPixels: 100 });
});
