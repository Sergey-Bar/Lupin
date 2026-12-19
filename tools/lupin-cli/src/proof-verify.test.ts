import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from './cli.js';
import { EXIT } from './errors.js';
import { buildProof, digestOfProof, verifyProof } from './proof-verify.js';

const FIELDS = {
  kind: 'quality-report',
  subjectId: 'install',
  generatedAt: '2026-12-19T08:00:00.000Z',
  expiresAt: null,
  issuer: 'lupin',
  payload: { b: 2, a: 1 },
};

/** The producer/CLI contract vector; the same value is pinned in `reporting/src/proof.test.ts`. */
const VECTOR_DIGEST = 'sha256:2cb3294ef499310c0ad39c18cca882a716236ac1d36713abe8e091fc2855ae52';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lupin-proof-'));
  temporary.push(dir);
  return dir;
}

function io(cwd: string, now = new Date('2026-12-19T09:00:00.000Z')) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      env: {},
      cwd,
      fetch: globalThis.fetch,
      now: () => now,
      out: (line: string) => out.push(line),
      err: (line: string) => err.push(line),
    },
    out,
    err,
  };
}

describe('lupin proof verify', () => {
  it('pins the canonical digest to the same vector the server producer uses', () => {
    expect(digestOfProof(FIELDS)).toBe(VECTOR_DIGEST);
    const proof = buildProof(FIELDS);
    expect(proof.digest).toBe(VECTOR_DIGEST);
    expect(verifyProof(proof).ok).toBe(true);
  });

  it('verifies an exported proof offline and prints its digest', async () => {
    const dir = await tempDir();
    await writeFile(path.join(dir, 'proof.json'), JSON.stringify(buildProof(FIELDS)));
    const { io: stream, out } = io(dir);
    expect(await run(['proof', 'verify', '--file', 'proof.json'], stream)).toBe(EXIT.ok);
    expect(out.join('\n')).toBe(`Proof valid: quality-report install (${VECTOR_DIGEST})`);
  });

  it('fails with exit 1 on a tampered, expired or revoked proof', async () => {
    const dir = await tempDir();
    const proof = buildProof({ ...FIELDS, expiresAt: '2026-12-19T10:00:00.000Z' });
    await writeFile(
      path.join(dir, 'tampered.json'),
      JSON.stringify({ ...proof, payload: { a: 9, b: 2 } }),
    );
    expect(await run(['proof', 'verify', '--file', 'tampered.json'], io(dir).io)).toBe(
      EXIT.gateFailed,
    );
    await writeFile(path.join(dir, 'expired.json'), JSON.stringify(proof));
    const late = io(dir, new Date('2026-12-19T11:00:00.000Z'));
    expect(await run(['proof', 'verify', '--file', 'expired.json'], late.io)).toBe(EXIT.gateFailed);
    expect(late.out.join('\n')).toContain('PROOF_EXPIRED');
    await writeFile(path.join(dir, 'revoked.json'), JSON.stringify([proof.digest]));
    const revoked = io(dir);
    expect(
      await run(
        ['proof', 'verify', '--file', 'expired.json', '--revoked', 'revoked.json'],
        revoked.io,
      ),
    ).toBe(EXIT.gateFailed);
    expect(revoked.out.join('\n')).toContain('PROOF_REVOKED');
  });

  it('refuses a missing file or bad usage with the documented exit code', async () => {
    const dir = await tempDir();
    expect(await run(['proof', 'verify', '--file', 'missing.json'], io(dir).io)).toBe(EXIT.refused);
    expect(await run(['proof', 'verify'], io(dir).io)).toBe(EXIT.usage);
    expect(await run(['proof', 'seal', '--file', 'x'], io(dir).io)).toBe(EXIT.usage);
  });
});
