import { describe, expect, it, vi } from 'vitest';
import {
  WEBHOOK_ID_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
  WebhookEnvelopeSchema,
} from '@lupin/shared-contracts';
import { deliverWebhook, signWebhook, verifyWebhookSignature } from './webhook-signing.js';

const NOW = new Date('2026-12-19T08:00:00.000Z');
const BODY = '{"id":"00000000-0000-4000-8000-000000000000","type":"run.completed"}';

describe('signed outbound webhooks', () => {
  it('signs timestamp plus the exact raw body, and verifies only that combination', () => {
    const timestamp = Math.floor(NOW.getTime() / 1000);
    const signature = signWebhook('secret', timestamp, BODY);
    expect(signature).toMatch(/^v1=[0-9a-f]{64}$/u);
    expect(verifyWebhookSignature('secret', String(timestamp), BODY, signature, NOW)).toBe(true);
    expect(verifyWebhookSignature('secret', String(timestamp), `${BODY} `, signature, NOW)).toBe(
      false,
    );
    expect(verifyWebhookSignature('other', String(timestamp), BODY, signature, NOW)).toBe(false);
    expect(verifyWebhookSignature('secret', String(timestamp + 1), BODY, signature, NOW)).toBe(
      false,
    );
  });

  it('refuses a stale timestamp, a malformed timestamp and an empty secret', () => {
    const timestamp = Math.floor(NOW.getTime() / 1000);
    const signature = signWebhook('secret', timestamp, BODY);
    const late = new Date(NOW.getTime() + 301_000);
    expect(verifyWebhookSignature('secret', String(timestamp), BODY, signature, late)).toBe(false);
    expect(verifyWebhookSignature('secret', 'not-a-time', BODY, signature, NOW)).toBe(false);
    expect(verifyWebhookSignature('', String(timestamp), BODY, signature, NOW)).toBe(false);
    expect(() => signWebhook('', timestamp, BODY)).toThrow(/non-empty secret/u);
  });

  it('delivers a catalog-typed envelope with the signature headers', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{}', { status: 202 }));
    const delivery = await deliverWebhook({
      url: 'https://consumer.example.test/hook',
      secret: 'secret',
      event: { type: 'gate.failed', data: { projectId: 'p-1', branch: 'main' } },
      now: () => NOW,
      fetcher,
    });
    expect(delivery.status).toBe(202);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://consumer.example.test/hook');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    const headers = init.headers as Record<string, string>;
    expect(headers['content-type']).toBe('application/json');
    const rawBody = String(init.body);
    const envelope = WebhookEnvelopeSchema.parse(JSON.parse(rawBody));
    expect(envelope).toMatchObject({ type: 'gate.failed', id: delivery.id });
    expect(headers[WEBHOOK_ID_HEADER]).toBe(envelope.id);
    expect(headers[WEBHOOK_TIMESTAMP_HEADER]).toBe(String(delivery.timestamp));
    expect(
      verifyWebhookSignature(
        'secret',
        headers[WEBHOOK_TIMESTAMP_HEADER] ?? '',
        rawBody,
        headers[WEBHOOK_SIGNATURE_HEADER] ?? '',
        NOW,
      ),
    ).toBe(true);
  });

  it('refuses an event outside the catalog and a non-2xx answer', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('no', { status: 500 }));
    await expect(
      deliverWebhook({
        url: 'https://consumer.example.test/hook',
        secret: 'secret',
        event: { type: 'made.up' as never, data: {} },
        now: () => NOW,
        fetcher,
      }),
    ).rejects.toThrow(/Invalid option|Invalid enum|expected/u);
    expect(fetcher).not.toHaveBeenCalled();
    await expect(
      deliverWebhook({
        url: 'https://consumer.example.test/hook',
        secret: 'secret',
        event: { type: 'run.failed', data: { runId: 'r-1' } },
        now: () => NOW,
        fetcher,
      }),
    ).rejects.toThrow(/status 500/u);
  });
});
