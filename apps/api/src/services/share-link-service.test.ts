import { describe, expect, it } from 'vitest';
import {
  createShareToken,
  redactShareSnapshot,
  shareTokenHash,
  verifyShareToken,
} from './share-link-service.js';

const secret = ['test', 'share', 'secret'].join('-');
const now = new Date('2026-12-19T12:00:00.000Z');

describe('share-link signing', () => {
  it('signs a payload that verifies until its expiry', () => {
    const token = createShareToken(secret, {
      v: 1,
      id: 'link-1',
      exp: Math.floor(now.getTime() / 1000) + 60,
    });
    expect(verifyShareToken(secret, token, now)).toEqual({
      ok: true,
      payload: { v: 1, id: 'link-1', exp: Math.floor(now.getTime() / 1000) + 60 },
    });
    expect(shareTokenHash(token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses a tampered token and an expired token', () => {
    const token = createShareToken(secret, {
      v: 1,
      id: 'link-1',
      exp: Math.floor(now.getTime() / 1000) + 60,
    });
    const [payload, signature] = token.split('.');
    expect(verifyShareToken(secret, `${String(payload)}.${String(signature)}x`, now)).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyShareToken('other-secret', token, now)).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyShareToken(secret, token, new Date(now.getTime() + 120_000))).toEqual({
      ok: false,
      reason: 'expired',
    });
    expect(verifyShareToken(secret, 'not-a-token', now)).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });
});

describe('share-link redaction', () => {
  const snapshot = {
    summary: { total: 4, secret: 'x', email: 'a@b.test' },
    runs: [{ id: 'r1', token: 'tok', owner: 'sam', nested: { password: 'p', keep: true } }],
  };

  it('strips credentials and personal fields in the standard profile', () => {
    expect(redactShareSnapshot(snapshot, 'standard')).toEqual({
      summary: { total: 4 },
      runs: [{ id: 'r1', owner: 'sam', nested: { keep: true } }],
    });
  });

  it('also strips ownership in the strict profile and leaves none untouched', () => {
    expect(redactShareSnapshot(snapshot, 'strict')).toEqual({
      summary: { total: 4 },
      runs: [{ id: 'r1', nested: { keep: true } }],
    });
    expect(redactShareSnapshot(snapshot, 'none')).toBe(snapshot);
  });
});
