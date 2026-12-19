import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  WEBHOOK_ID_HEADER,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_SIGNATURE_VERSION,
  WEBHOOK_TIMESTAMP_HEADER,
  WEBHOOK_TOLERANCE_SECONDS,
  WebhookEnvelopeSchema,
  type WebhookEventType,
} from '@lupin/shared-contracts';

/**
 * Outbound webhooks: one HMAC-SHA256 signature over `timestamp.rawBody`, a timestamped
 * envelope, and verification that refuses stale or altered deliveries.
 *
 * The signature is `v1=<hex>` where the HMAC key is the subscription's shared secret and the
 * message is `${timestamp}.${rawBody}`. A receiver recomputes it on the exact bytes it got:
 * parsing JSON before verifying would let whitespace or number formatting differ between the
 * signer and the verifier. The timestamp is unix seconds and must be within
 * {@link WEBHOOK_TOLERANCE_SECONDS} of the receiver's clock.
 */
export function signWebhook(secret: string, timestamp: number | string, rawBody: string): string {
  if (secret.length === 0) throw new Error('A webhook needs a non-empty secret');
  const digest = createHmac('sha256', secret)
    .update(`${String(timestamp)}.${rawBody}`, 'utf8')
    .digest('hex');
  return `${WEBHOOK_SIGNATURE_VERSION}=${digest}`;
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
  signature: string,
  now: Date = new Date(),
  toleranceSeconds: number = WEBHOOK_TOLERANCE_SECONDS,
): boolean {
  if (secret.length === 0 || !/^\d+$/u.test(timestamp)) return false;
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds)) return false;
  if (Math.abs(now.getTime() / 1000 - seconds) > toleranceSeconds) return false;
  const expected = signWebhook(secret, timestamp, rawBody);
  const left = Buffer.from(signature, 'utf8');
  const right = Buffer.from(expected, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface WebhookDeliveryOptions {
  url: string;
  secret: string;
  event: { type: WebhookEventType; data: Record<string, unknown> };
  now?: () => Date;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export interface WebhookDelivery {
  id: string;
  status: number;
  timestamp: number;
  signature: string;
}

export async function deliverWebhook(options: WebhookDeliveryOptions): Promise<WebhookDelivery> {
  const at = options.now?.() ?? new Date();
  const envelope = WebhookEnvelopeSchema.parse({
    id: randomUUID(),
    type: options.event.type,
    createdAt: at.toISOString(),
    data: options.event.data,
  });
  const rawBody = JSON.stringify(envelope);
  const timestamp = Math.floor(at.getTime() / 1000);
  const signature = signWebhook(options.secret, timestamp, rawBody);
  const fetcher = options.fetcher ?? fetch;
  const response = await fetcher(options.url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [WEBHOOK_ID_HEADER]: envelope.id,
      [WEBHOOK_TIMESTAMP_HEADER]: String(timestamp),
      [WEBHOOK_SIGNATURE_HEADER]: signature,
    },
    body: rawBody,
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
  });
  if (!response.ok) {
    throw new Error(`Webhook delivery failed with status ${String(response.status)}`);
  }
  return { id: envelope.id, status: response.status, timestamp, signature };
}
