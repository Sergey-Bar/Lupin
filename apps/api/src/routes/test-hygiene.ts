import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod/v4';
import { TestHygieneUploadBodySchema, type TestHygieneScanResult } from '@lupin/shared-contracts';
import { domainErrorResponse } from '../errors/boundary.js';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { invalidRequest } from '../http/invalid-request.js';
import { type CallerResolver } from '../http/roles.js';
import { uploaderActor } from '../http/uploader.js';
import { audit } from '../services/access-service.js';
import type { HealthStoreOptions } from '../services/health-findings.js';

/**
 * The built-in test-hygiene upload: a CI job sends the test and CI files the server cannot
 * read. The findings are stored through the one health lifecycle, so the same scan from a
 * local checkout and from CI is the same evidence.
 */
export interface TestHygieneRouteOptions extends HealthStoreOptions {
  access: CallerResolver;
  /** The health upload's guard (`http/uploader.ts`), shared rather than rebuilt. */
  uploader: MiddlewareHandler;
  ingest: (projectId: string, input: TestHygieneInput) => Promise<TestHygieneScanResult>;
}

export interface TestHygieneInput {
  branch?: string | undefined;
  commit?: string | undefined;
  files: readonly { path: string; text: string }[];
  heuristics: boolean;
  source: 'ci';
}

/** Up to 500 files of at most 256 KiB each; a body over this is refused before it is read. */
export const TEST_HYGIENE_MAX_BYTES = 16 * 1024 * 1024;

const QuerySchema = z.object({
  heuristics: z.enum(['true', 'false']).default('false'),
});

export function createTestHygieneRoutes(options: TestHygieneRouteOptions): Hono {
  const app = new Hono();

  app.post(
    '/api/v1/projects/:id/health/test-hygiene',
    options.uploader,
    bodyLimit({
      maxSize: TEST_HYGIENE_MAX_BYTES,
      onError: (context) =>
        domainErrorResponse(
          context,
          new DomainError(
            ErrorCode.PAYLOAD_TOO_LARGE,
            `Test-hygiene upload larger than ${String(TEST_HYGIENE_MAX_BYTES)} bytes`,
          ),
        ),
    }),
    async (context) => {
      const query = QuerySchema.safeParse(context.req.query());
      if (!query.success)
        return invalidRequest(context, 'Invalid test-hygiene query', query.error.issues);
      const parsed = TestHygieneUploadBodySchema.safeParse(
        await context.req.json().catch(() => null),
      );
      if (!parsed.success) {
        return invalidRequest(context, 'Invalid test-hygiene upload', parsed.error.issues);
      }
      const projectId = context.req.param('id');
      const result = await options.ingest(projectId, {
        branch: parsed.data.branch,
        commit: parsed.data.commit,
        files: parsed.data.files,
        heuristics: query.data.heuristics === 'true',
        source: 'ci',
      });
      await audit(options, {
        actor: await uploaderActor(context, options.access),
        action: 'health.test-hygiene.upload',
        resourceType: 'project',
        resourceId: projectId,
        // Counts only, never a path or a line of source.
        details: {
          branch: result.branch,
          files: result.filesScanned,
          ignored: result.ignored,
          truncated: result.truncated,
          heuristics: result.heuristics,
          findings: result.findings,
        },
      });
      return context.json(result, 201);
    },
  );

  return app;
}
