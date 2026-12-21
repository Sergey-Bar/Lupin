import { z } from 'zod/v4';

/**
 * Outbound webhooks: the event catalog, and the envelope every delivery carries.
 *
 * A consumer subscribes to a type from this catalog rather than to a free-form string, and the
 * set is closed here so a new event is a deliberate addition a reviewer sees. The delivery is
 * signed (`apps/api/src/services/webhook-signing.ts`): the signature covers the timestamp and
 * the exact raw body under `Lupin-Webhook-Signature: v1=<hex>`, with the id in
 * `Lupin-Webhook-Id` and the unix seconds in `Lupin-Webhook-Timestamp`. A receiver recomputes
 * HMAC-SHA256(secret, `${timestamp}.${rawBody}`) and refuses a timestamp older than five
 * minutes, so a captured request cannot be replayed later.
 */
export const WEBHOOK_EVENT_TYPES = [
  'run.completed',
  'run.failed',
  'gate.failed',
  'finding.opened',
  'report.delivered',
  'share.opened',
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export const WEBHOOK_SIGNATURE_HEADER = ['Lupin', 'Webhook', 'Signature'].join('-');
export const WEBHOOK_ID_HEADER = 'Lupin-Webhook-Id';
export const WEBHOOK_TIMESTAMP_HEADER = 'Lupin-Webhook-Timestamp';
export const WEBHOOK_SIGNATURE_VERSION = 'v1';
export const WEBHOOK_TOLERANCE_SECONDS = 300;

export const WebhookEnvelopeSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(WEBHOOK_EVENT_TYPES),
  createdAt: z.string().datetime(),
  data: z.record(z.string(), z.unknown()),
});
export type WebhookEnvelope = z.infer<typeof WebhookEnvelopeSchema>;
