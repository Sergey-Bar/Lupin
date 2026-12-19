import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { optional, parseOptions, required } from './args.js';
import type { Io } from './commands.js';
import { CliError, EXIT, usage } from './errors.js';

/**
 * `lupin proof verify` — offline verification of an exported proof bundle.
 *
 * The CLI is dependency-free, so this module carries its own canonical JSON and digest code
 * rather than importing `@lupin/reporting`. The two implementations are pinned to one vector
 * in `proof.test.ts` and `proof-verify.test.ts`; a change to the canonical form has to change
 * both or the tests disagree.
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

export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('A proof cannot carry a non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${entries.join(',')}}`;
  }
  throw new Error(`A proof cannot carry a ${typeof value}`);
}

export function digestOfProof(fields: ProofFields): string {
  const material = {
    schemaVersion: PROOF_SCHEMA_VERSION,
    kind: fields.kind,
    subjectId: fields.subjectId,
    generatedAt: fields.generatedAt,
    expiresAt: fields.expiresAt ?? null,
    issuer: fields.issuer,
    payload: fields.payload,
  };
  return `sha256:${createHash('sha256').update(canonicalJson(material), 'utf8').digest('hex')}`;
}

export function buildProof(fields: ProofFields): ProofBundle {
  const normalised: ProofFields = { ...fields, expiresAt: fields.expiresAt ?? null };
  return {
    schemaVersion: PROOF_SCHEMA_VERSION,
    ...normalised,
    digest: digestOfProof(normalised),
  };
}

const DIGEST = /^sha256:[0-9a-f]{64}$/u;

function invalid(message: string): ProofVerification {
  return { ok: false, code: 'INVALID_PROOF', message };
}

export function verifyProof(
  input: unknown,
  options: { now?: Date; revoked?: readonly string[] } = {},
): ProofVerification {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid('A proof must be a JSON object');
  }
  const record = input as Record<string, unknown>;
  if (typeof record.schemaVersion !== 'string') return invalid('A proof needs a schemaVersion');
  if (record.schemaVersion !== PROOF_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'UNSUPPORTED_PROOF_VERSION',
      message: `Unsupported proof schema version ${record.schemaVersion}; this verifier reads version 1`,
    };
  }
  for (const field of ['kind', 'subjectId', 'generatedAt', 'issuer', 'digest']) {
    if (typeof record[field] !== 'string' || record[field].length === 0) {
      return invalid(`A proof needs a non-empty ${field}`);
    }
  }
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
  const fields: ProofFields = {
    kind: record.kind as string,
    subjectId: record.subjectId as string,
    generatedAt: record.generatedAt as string,
    expiresAt,
    issuer: record.issuer as string,
    payload: record.payload,
  };
  let expected: string;
  try {
    expected = digestOfProof(fields);
  } catch (error) {
    return invalid(error instanceof Error ? error.message : String(error));
  }
  if (expected !== digest) {
    return {
      ok: false,
      code: 'PROOF_TAMPERED',
      message: 'The proof digest does not match its fields; it was changed after it was issued',
    };
  }
  if ((options.revoked ?? []).includes(digest)) {
    return { ok: false, code: 'PROOF_REVOKED', message: 'The proof digest is revoked' };
  }
  const now = options.now ?? new Date();
  if (expires !== null && now.getTime() >= expires) {
    return { ok: false, code: 'PROOF_EXPIRED', message: 'The proof is past its expiresAt' };
  }
  return { ok: true, proof: { schemaVersion: PROOF_SCHEMA_VERSION, ...fields, digest } };
}

function parseTimestamp(value: string | undefined): Date | undefined {
  if (value === undefined) return undefined;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw usage(`--now is not a timestamp: ${value}`);
  return new Date(parsed);
}

function parseRevoked(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    if (!raw.every((entry) => typeof entry === 'string')) {
      throw new CliError('The revocation list must contain only digest strings', EXIT.refused);
    }
    return raw;
  }
  if (
    typeof raw === 'object' &&
    raw !== null &&
    Array.isArray((raw as { revoked?: unknown }).revoked)
  ) {
    return parseRevoked((raw as { revoked: unknown }).revoked);
  }
  throw new CliError(
    'The revocation list must be an array of digests or {"revoked":[digests]}',
    EXIT.refused,
  );
}

export async function proof(argv: readonly string[], io: Io): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub !== 'verify') {
    throw usage(
      'Usage: lupin proof verify --file <proof.json> [--revoked <list.json>] [--now <iso>]',
    );
  }
  const parsed = parseOptions(rest, { values: ['file', 'revoked', 'now'] });
  const file = required(parsed, 'file');
  const revokedPath = optional(parsed, 'revoked');
  const now = parseTimestamp(optional(parsed, 'now')) ?? io.now();

  let rawProof: unknown;
  try {
    rawProof = JSON.parse(await readFile(path.resolve(io.cwd, file), 'utf8'));
  } catch (error) {
    throw new CliError(
      `Could not read proof ${file}: ${error instanceof Error ? error.message : String(error)}`,
      EXIT.refused,
    );
  }
  let revoked: string[] = [];
  if (revokedPath !== undefined) {
    try {
      revoked = parseRevoked(
        JSON.parse(await readFile(path.resolve(io.cwd, revokedPath), 'utf8')) as unknown,
      );
    } catch (error) {
      if (error instanceof CliError) throw error;
      throw new CliError(
        `Could not read revocation list ${revokedPath}: ${error instanceof Error ? error.message : String(error)}`,
        EXIT.refused,
      );
    }
  }
  const result = verifyProof(rawProof, { now, revoked });
  if (!result.ok) {
    io.out(`${result.code}: ${result.message}`);
    return EXIT.gateFailed;
  }
  io.out(`Proof valid: ${result.proof.kind} ${result.proof.subjectId} (${result.proof.digest})`);
  return EXIT.ok;
}
