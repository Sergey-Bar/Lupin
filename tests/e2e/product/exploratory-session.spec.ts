import { expect, test } from '@playwright/test';
import { API_AUTH_HEADERS, API_BASE, WEB_BASE } from '../support/config.js';
import { authenticate } from '../support/session.js';

/**
 * Exploratory sessions (QA OS T5): a charter with time box, recorded through the API, then
 * read on the Quality Desk screen, where the sessions that found the gaps are listed.
 *
 * The session is workspace-level, so the spec picks a charter no other run uses and asserts on
 * that charter rather than on a list length another spec's session would move.
 */
test.describe('exploratory sessions', () => {
  test('a recorded charter is listed on the Quality Desk', async ({ page, context, request }) => {
    const charter = `Explore checkout with unusual cards ${String(Date.now())}`;
    const created = await request.post(`${API_BASE}/api/v1/exploratory`, {
      headers: { ...API_AUTH_HEADERS, 'content-type': 'application/json' },
      data: { charter, durationMinutes: 45 },
    });
    expect(created.status(), await created.text()).toBe(201);
    const session = (await created.json()) as {
      id: string;
      charter: string;
      durationMinutes: number;
    };
    expect(session.charter).toBe(charter);
    expect(session.durationMinutes).toBe(45);

    const listed = await request.get(`${API_BASE}/api/v1/exploratory`, {
      headers: API_AUTH_HEADERS,
    });
    expect(listed.status()).toBe(200);
    const sessions = ((await listed.json()) as { sessions: Array<{ id: string }> }).sessions;
    expect(sessions.map((entry) => entry.id)).toContain(session.id);

    await authenticate(context, request);
    await page.goto(`${WEB_BASE}/dashboard/tests/desk`);
    const desk = page.getByTestId('desk-exploratory');
    await expect(desk).toBeVisible({ timeout: 15_000 });
    await expect(desk).toContainText(charter);
    await expect(desk).toContainText('45 min');
  });
});
