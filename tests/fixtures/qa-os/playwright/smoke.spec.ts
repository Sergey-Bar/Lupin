import { expect, test } from '@playwright/test';

test('renders a heading', async ({ page }) => {
  await page.setContent('<h1>Lupin</h1>');
  await expect(page.locator('h1')).toHaveText('Lupin');
});
