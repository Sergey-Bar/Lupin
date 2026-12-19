import { describe, expect, it } from 'vitest';
import { buildProof, canonicalProofJson, digestOfProof, verifyProof } from './proof.js';

const fields = {
  kind: 'quality-report',
  subjectId: 'install',
  generatedAt: '2026-12-19T08:00:00.000Z',
  expiresAt: null,
  issuer: 'lupin',
  payload: { b: 2, a: 1 },
};

describe('proof bundles', () => {
  it('canonicalises an object by sorted keys and no whitespace', () => {
    expect(canonicalProofJson({ b: [2, { z: 'x', a: true }], a: null })).toBe(
      '{"a":null,"b":[2,{"a":true,"z":"x"}]}',
    );
    expect(() => canonicalProofJson({ n: Number.NaN })).toThrow(/non-finite/u);
    expect(() => canonicalProofJson(undefined)).toThrow(/cannot carry/u);
  });

  it('produces the same digest for the same fields whatever the key order of the input', () => {
    const first = buildProof(fields);
    const second = buildProof({
      payload: { a: 1, b: 2 },
      issuer: 'lupin',
      expiresAt: null,
      generatedAt: fields.generatedAt,
      subjectId: 'install',
      kind: 'quality-report',
    });
    expect(first.digest).toBe(second.digest);
    expect(first.digest).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(verifyProof(first)).toMatchObject({ ok: true });
  });

  it('detects tampering with the payload or any signed field', () => {
    const proof = buildProof(fields);
    expect(verifyProof({ ...proof, payload: { a: 9 } })).toMatchObject({
      ok: false,
      code: 'PROOF_TAMPERED',
    });
    expect(verifyProof({ ...proof, subjectId: 'another' })).toMatchObject({
      ok: false,
      code: 'PROOF_TAMPERED',
    });
    expect(verifyProof({ ...proof, digest: 'sha256:' + 'a'.repeat(64) })).toMatchObject({
      ok: false,
      code: 'PROOF_TAMPERED',
    });
  });

  it('refuses a proof past its expiry and one on the revocation list', () => {
    const expiring = buildProof({ ...fields, expiresAt: '2026-12-20T00:00:00.000Z' });
    expect(verifyProof(expiring, { now: new Date('2026-12-19T23:59:59.000Z') }).ok).toBe(true);
    expect(verifyProof(expiring, { now: new Date('2026-12-20T00:00:00.000Z') })).toMatchObject({
      ok: false,
      code: 'PROOF_EXPIRED',
    });
    const revoked = verifyProof(expiring, { revoked: [expiring.digest] });
    expect(revoked).toMatchObject({ ok: false, code: 'PROOF_REVOKED' });
  });

  it('refuses another schema version and malformed bundles', () => {
    expect(verifyProof({ ...buildProof(fields), schemaVersion: '2' })).toMatchObject({
      ok: false,
      code: 'UNSUPPORTED_PROOF_VERSION',
    });
    expect(verifyProof(null)).toMatchObject({ ok: false, code: 'INVALID_PROOF' });
    expect(verifyProof({ ...buildProof(fields), digest: 'md5:x' })).toMatchObject({
      ok: false,
      code: 'INVALID_PROOF',
    });
  });

  it('keeps the canonical digest stable across the producer and the CLI contract', () => {
    const vector = fields;
    expect(digestOfProof(vector)).toBe(
      'sha256:2cb3294ef499310c0ad39c18cca882a716236ac1d36713abe8e091fc2855ae52',
    );
  });
});
