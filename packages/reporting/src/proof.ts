import { createHash } from 'node:crypto';

/**
 * The open proof bundle: a deterministic, self-contained record whose digest covers every
 * field the reader relies on.
 *
 * The bundle is JSON and carries no server dependency: `lupin proof verify` checks it offline,
 * and any consumer can recompute the digest from the canonical JSON. The canonical form is
 * RFC 8785-style for the JSON values a proof may carry: object keys sorted, no whitespace, and
 * `expiresAt` normalised to `null` so an absent expiry and an explicit `null` hash the same
 * way. Numbers use `JSON.stringify`, which for finite JSON numbers is the ECMAScript shortest
 * round-trip form both producers and the CLI share.
 */
export const PROOF_SCHEMA_VERSION = '1' as const;

export type ProofFailureCode =
  | 'INVALID_PROOF'
  | 'UNSUPPORTED_PROOF_VERSION'
  | 'PROOF_TAMPERED'
  | 'PROOF_EXPIRED'
  | 'PROOF_REVOKED';

export interface ProofFields {
  kind: string;
  subjectId: string;
  generatedAt: string;
  expiresAt: string | null;
  issuer: string;
  payload: unknown;
}

export interface ProofBundle extends ProofFields {
  schemaVersion: typeof PROOF_SCHEMA_VERSION;
  digest: string;
}

export type ProofVerification =
  { ok: true; proof: ProofBundle } | { ok: false; code: ProofFailureCode; message: string };

export function canonicalProofJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('A proof cannot carry a non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalProofJson).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalProofJson(record[key])}`);
    return `{${entries.join(',')}}`;
  }
  throw new Error(`A proof cannot carry a ${typeof value}`);
}

function materialOf(fields: ProofFields): Record<string, unknown> {
  return {
    schemaVersion: PROOF_SCHEMA_VERSION,
    kind: fields.kind,
    subjectId: fields.subjectId,
    generatedAt: fields.generatedAt,
    expiresAt: fields.expiresAt ?? null,
    issuer: fields.issuer,
    payload: fields.payload,
  };
}

export function digestOfProof(fields: ProofFields): string {
  return `sha256:${createHash('sha256')
    .update(canonicalProofJson(materialOf(fields)), 'utf8')
    .digest('hex')}`;
}

export function buildProof(
  input: ProofFields & { schemaVersion?: typeof PROOF_SCHEMA_VERSION },
): ProofBundle {
  if (input.schemaVersion !== undefined && input.schemaVersion !== PROOF_SCHEMA_VERSION) {
    throw new Error(`Unsupported proof schema version ${String(input.schemaVersion)}`);
  }
  const fields: ProofFields = {
    kind: input.kind,
    subjectId: input.subjectId,
    generatedAt: input.generatedAt,
    expiresAt: input.expiresAt ?? null,
    issuer: input.issuer,
    payload: input.payload,
  };
  return { schemaVersion: PROOF_SCHEMA_VERSION, ...fields, digest: digestOfProof(fields) };
}

const DIGEST = /^sha256:[0-9a-f]{64}$/u;

function invalid(message: string): ProofVerification {
  return { ok: false, code: 'INVALID_PROOF', message };
}

function objectRecord(input: unknown): Record<string, unknown> | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  return input as Record<string, unknown>;
}

function schemaFailure(record: Record<string, unknown>): ProofVerification | null {
  if (typeof record.schemaVersion !== 'string') return invalid('A proof needs a schemaVersion');
  if (record.schemaVersion === PROOF_SCHEMA_VERSION) return null;
  return {
    ok: false,
    code: 'UNSUPPORTED_PROOF_VERSION',
    message: `Unsupported proof schema version ${record.schemaVersion}; this verifier reads version 1`,
  };
}

function missingField(record: Record<string, unknown>): string | null {
  for (const field of ['kind', 'subjectId', 'generatedAt', 'issuer', 'digest']) {
    if (typeof record[field] !== 'string' || record[field].length === 0) {
      return `A proof needs a non-empty ${field}`;
    }
  }
  return null;
}

interface ParsedProofFields {
  fields: ProofFields;
  digest: string;
  expires: number | null;
}

function parseProofFields(record: Record<string, unknown>): ParsedProofFields | ProofVerification {
  const missing = missingField(record);
  if (missing !== null) return invalid(missing);
  const expiresAt = record.expiresAt ?? null;
  if (expiresAt !== null && typeof expiresAt !== 'string') {
    return invalid('A proof expiresAt must be an ISO timestamp or null');
  }
  const generated = Date.parse(record.generatedAt as string);
  if (!Number.isFinite(generated)) return invalid('A proof generatedAt is not a timestamp');
  const expires = expiresAt === null ? null : Date.parse(expiresAt);
  if (expires !== null && !Number.isFinite(expires)) {
    return invalid('A proof expiresAt is not a timestamp');
  }
  const digest = record.digest as string;
  if (!DIGEST.test(digest)) return invalid('A proof digest must be sha256:<64 hex>');
  return {
    fields: {
      kind: record.kind as string,
      subjectId: record.subjectId as string,
      generatedAt: record.generatedAt as string,
      expiresAt,
      issuer: record.issuer as string,
      payload: record.payload,
    },
    digest,
    expires,
  };
}

function digestFailure(fields: ProofFields, digest: string): ProofVerification | null {
  let expected: string;
  try {
    expected = digestOfProof(fields);
  } catch (error) {
    return invalid(error instanceof Error ? error.message : String(error));
  }
  if (expected === digest) return null;
  return {
    ok: false,
    code: 'PROOF_TAMPERED',
    message: 'The proof digest does not match its fields; it was changed after it was issued',
  };
}

function revocationFailure(
  digest: string,
  revoked: readonly string[] | undefined,
): ProofVerification | null {
  if (!(revoked ?? []).includes(digest)) return null;
  return { ok: false, code: 'PROOF_REVOKED', message: 'The proof digest is revoked' };
}

function expiryFailure(
  expires: number | null,
  nowOption: Date | undefined,
): ProofVerification | null {
  if (expires === null) return null;
  const now = nowOption ?? new Date();
  if (now.getTime() < expires) return null;
  return { ok: false, code: 'PROOF_EXPIRED', message: 'The proof is past its expiresAt' };
}

export function verifyProof(
  input: unknown,
  options: { now?: Date; revoked?: readonly string[] } = {},
): ProofVerification {
  const record = objectRecord(input);
  if (record === null) return invalid('A proof must be a JSON object');
  const badSchema = schemaFailure(record);
  if (badSchema !== null) return badSchema;
  const parsed = parseProofFields(record);
  if ('ok' in parsed) return parsed;
  const { fields, digest, expires } = parsed;
  const badDigest = digestFailure(fields, digest);
  if (badDigest !== null) return badDigest;
  const badRevocation = revocationFailure(digest, options.revoked);
  if (badRevocation !== null) return badRevocation;
  const badExpiry = expiryFailure(expires, options.now);
  if (badExpiry !== null) return badExpiry;
  return {
    ok: true,
    proof: { schemaVersion: PROOF_SCHEMA_VERSION, ...fields, digest },
  };
}
