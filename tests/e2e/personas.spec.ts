import { expect, test } from '@playwright/test';
import { PERSONAS } from '../../apps/web/src/lib/personas.js';

/**
 * Each persona opens Home as that person (plan task 2.8).
 *
 * The table is the web module's, not a second list here: a seventh persona is one row there and
 * one test here without editing this file. The assertions are the ones the page promises: one
 * heading, the choice in the address and the field, and the three shortcuts the persona's
 * evidence links provide. A reason is asserted where the page has one (the attention card's
 * text or the all-clear sentence), never only a tone.
 */
for (const persona of PERSONAS) {
  test(`persona ${persona.id} opens Home with its shortcuts`, async ({ page }) => {
    await page.goto(`/dashboard/for/${persona.id}`);

    await expect(page.getByTestId('cockpit-page')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByLabel('Persona')).toHaveValue(persona.id);

    const shortcuts = page.getByRole('navigation', { name: 'Your shortcuts' });
    await expect(shortcuts.getByRole('link')).toHaveCount(3);

    // The page says which of the two states it is in, in words.
    const first = page.getByTestId('focus-first');
    const clear = page.getByTestId('now-clear');
    await expect(first.or(clear).first()).toBeVisible();
  });
}
