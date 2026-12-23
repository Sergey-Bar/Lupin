import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signed, expiring share links (E3). The token is `base64url(payload).base64url(hmac)`;
 * the database stores only its hash so a leaked database row is not a usable link.
 */
export type ShareResourceType = 'dashboard' | 'report';
export type ShareRedactionProfile = 'standard' | 'strict' | 'none';

export interface ShareTokenPayload {
  v: 1;
  id: string;
  exp: number;
}

function base64url(value: Buffer | string): string {
  const buffer = typeof value === 'string' ? Buffer.from(value, 'utf8') : value;
  return buffer.toString('base64').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function fromBase64url(value: string): string {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  return Buffer.from(value.replaceAll('-', '+').replaceAll('_', '/') + padding, 'base64').toString(
    'utf8',
  );
}

function signatureOf(secret: string, encoded: string): Buffer {
  return createHmac('sha256', `lupin-share-link-v1:${secret}`).update(`v1.${encoded}`).digest();
}

export function createShareToken(secret: string, payload: ShareTokenPayload): string {
  const encoded = base64url(JSON.stringify(payload));
  return `${encoded}.${base64url(signatureOf(secret, encoded))}`;
}

export function shareTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function verifyShareToken(
  secret: string,
  token: string,
  now: Date = new Date(),
): { ok: true; payload: ShareTokenPayload } | { ok: false; reason: 'invalid' | 'expired' } {
  const [encoded, supplied] = token.split('.');
  if (encoded === undefined || supplied === undefined) return { ok: false, reason: 'invalid' };
  const expected = signatureOf(secret, encoded);
  const actual = Buffer.from(supplied, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { ok: false, reason: 'invalid' };
  }
  let payload: ShareTokenPayload;
  try {
    payload = JSON.parse(fromBase64url(encoded)) as ShareTokenPayload;
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (payload.v !== 1 || typeof payload.id !== 'string' || typeof payload.exp !== 'number') {
    return { ok: false, reason: 'invalid' };
  }
  if (payload.exp <= Math.floor(now.getTime() / 1000)) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}

const STANDARD_REDACTED_KEYS = new Set([
  'secret',
  'secrets',
  'token',
  'tokens',
  'password',
  'authorization',
  'cookie',
  'apikey',
  'accesskey',
  'privatekey',
  'credential',
  'credentials',
  'email',
  'phone',
  'giturl',
]);

const STRICT_REDACTED_KEYS = new Set([
  ...STANDARD_REDACTED_KEYS,
  'owner',
  'ownerid',
  'createdby',
  'updatedby',
  'actor',
  'actors',
  'user',
  'users',
  'member',
  'members',
]);

function redactedKey(key: string, profile: ShareRedactionProfile): boolean {
  const lower = key.toLowerCase();
  if (STANDARD_REDACTED_KEYS.has(lower)) return true;
  return profile === 'strict' && STRICT_REDACTED_KEYS.has(lower);
}

function redactObject(
  value: Record<string, unknown>,
  profile: ShareRedactionProfile,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (redactedKey(key, profile)) continue;
    result[key] = redactValue(child, profile);
  }
  return result;
}

function redactValue(value: unknown, profile: ShareRedactionProfile): unknown {
  if (Array.isArray(value)) return value.map((child) => redactValue(child, profile));
  if (value !== null && typeof value === 'object') {
    return redactObject(value as Record<string, unknown>, profile);
  }
  return value;
}

export function redactShareSnapshot(
  value: Record<string, unknown>,
  profile: ShareRedactionProfile,
): Record<string, unknown> {
  if (profile === 'none') return value;
  return redactObject(value, profile);
}
