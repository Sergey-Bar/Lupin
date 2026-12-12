import { z } from 'zod/v4';

/**
 * The built-in test-hygiene scan: a whole-tree look for the anti-patterns that make a green
 * suite untrustworthy.
 *
 * The upload door carries the files a CI job found, because a git-sourced project has no
 * checkout on the server. A local checkout is walked by the service instead. Either way the
 * scan is the same pure function and its findings enter the same health lifecycle.
 */
export const MAX_TEST_HYGIENE_FILES = 500;
export const MAX_TEST_HYGIENE_FILE_BYTES = 256 * 1024;

/** `POST /api/v1/projects/:id/health/test-hygiene`: CI sends the files the server cannot read. */
export const TestHygieneUploadBodySchema = z.object({
  branch: z.string().trim().min(1).max(255).optional(),
  commit: z
    .string()
    .regex(/^[0-9a-f]{7,64}$/iu)
    .optional(),
  files: z
    .array(
      z.object({
        path: z.string().min(1).max(1000),
        text: z.string().max(MAX_TEST_HYGIENE_FILE_BYTES),
      }),
    )
    .max(MAX_TEST_HYGIENE_FILES),
});
export type TestHygieneUploadBody = z.infer<typeof TestHygieneUploadBodySchema>;

export const TestHygieneScanResultSchema = z.object({
  branch: z.string().min(1),
  filesScanned: z.number().int().min(0),
  /** Files sent or found that are not test or CI source, and so were not read. */
  ignored: z.number().int().min(0),
  /** The scan stopped at a file or byte limit, so an absent finding was not checked. */
  truncated: z.boolean(),
  findings: z.object({
    new: z.number().int().min(0),
    persisting: z.number().int().min(0),
    fixed: z.number().int().min(0),
  }),
  /** Whether the heuristic rules were enabled for this scan. */
  heuristics: z.boolean(),
});
export type TestHygieneScanResult = z.infer<typeof TestHygieneScanResultSchema>;
