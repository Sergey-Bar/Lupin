import { describe, expect, it } from 'vitest';
import {
  MAX_TEST_HYGIENE_FILE_BYTES,
  MAX_TEST_HYGIENE_FILES,
  TestHygieneScanResultSchema,
  TestHygieneUploadBodySchema,
} from './test-hygiene.js';

const file = { path: 'tests/a.test.ts', text: 'it.only("x", () => {});' };

describe('the test-hygiene contracts', () => {
  it('takes a file set with an optional branch and commit', () => {
    expect(TestHygieneUploadBodySchema.safeParse({ files: [file] }).success).toBe(true);
    expect(
      TestHygieneUploadBodySchema.safeParse({ branch: 'main', commit: 'ABCDEF1', files: [file] })
        .success,
    ).toBe(true);
  });

  it('bounds the file count and each file', () => {
    expect(
      TestHygieneUploadBodySchema.safeParse({
        files: Array.from({ length: MAX_TEST_HYGIENE_FILES + 1 }, () => file),
      }).success,
    ).toBe(false);
    expect(
      TestHygieneUploadBodySchema.safeParse({
        files: [{ path: 'tests/a.test.ts', text: 'x'.repeat(MAX_TEST_HYGIENE_FILE_BYTES + 1) }],
      }).success,
    ).toBe(false);
  });

  it('refuses a body without files and a commit that is not a sha', () => {
    expect(TestHygieneUploadBodySchema.safeParse({}).success).toBe(false);
    expect(
      TestHygieneUploadBodySchema.safeParse({ commit: 'not-a-sha', files: [file] }).success,
    ).toBe(false);
  });

  it('reads the scan result as the route writes it', () => {
    const result = {
      branch: 'main',
      filesScanned: 1,
      ignored: 0,
      truncated: false,
      heuristics: false,
      findings: { new: 1, persisting: 0, fixed: 0 },
    };
    expect(TestHygieneScanResultSchema.parse(result)).toEqual(result);
    expect(
      TestHygieneScanResultSchema.safeParse({ ...result, findings: { new: -1 } }).success,
    ).toBe(false);
  });
});
