import { describe, expect, it } from 'vitest';
import type { NotificationsClient } from '../lib/notifications-client.js';
import { failure, saveSubscription, timeOfCron } from './notifications-schedule.js';

describe('notification schedule helpers', () => {
  it('reads a failure detail or falls back', () => {
    expect(failure({ detail: 'No such channel' }, 'fallback')).toBe('No such channel');
    expect(failure({ detail: 5 }, 'fallback')).toBe('fallback');
    expect(failure(null, 'fallback')).toBe('fallback');
  });

  it('formats valid cron times and falls back on a non-numeric expression', () => {
    expect(timeOfCron('5 10 * * *')).toBe('10:05');
    expect(timeOfCron('7 10 * * *')).toBe('10:07');
    expect(timeOfCron('5 * * * *')).toBe('09:00');
    expect(timeOfCron('x y * * *')).toBe('09:00');
  });

  it('updates an existing subscription when the client supports it and creates otherwise', async () => {
    const draft = {
      channelId: 'c1',
      cadence: 'daily' as const,
      time: '09:00',
      weekday: 1,
      timezone: 'UTC',
      audience: 'general' as const,
      format: 'chat' as const,
    };
    const updated = { id: 's1', describe: 'updated', ...draft };
    const created = { id: 's2', describe: 'created', ...draft };
    const updateSubscription = async () => updated;
    const createSubscription = async () => created;
    const client = { updateSubscription, createSubscription } as unknown as NotificationsClient;
    expect(await saveSubscription(client, 's1', draft)).toBe(updated);
    expect(await saveSubscription(client, null, draft)).toBe(created);
    expect(
      await saveSubscription({ createSubscription } as unknown as NotificationsClient, 's1', draft),
    ).toBe(created);
  });
});
