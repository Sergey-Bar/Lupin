import { Hono, type Context } from 'hono';
import { z } from 'zod/v4';
import {
  buildProof,
  buildQualityReport,
  renderQualityReportCsv,
  renderQualityReportHtml,
  renderQualityReportJson,
  renderQualityReportPdf,
} from '@lupin/reporting';
import {
  CockpitWindowSchema,
  type CockpitWindow,
  type QualityReport,
} from '@lupin/shared-contracts';
import { invalidRequest } from '../http/invalid-request.js';
import { requireRole, type CallerResolver } from '../http/roles.js';
import { cockpit } from '../services/cockpit-service.js';
import {
  getProject,
  type ProjectRegistryServiceOptions,
} from '../services/project-registry-service.js';

/**
 * The Quality & Health report in three formats, over the same model.
 *
 * The install-wide export lives at `/api/v1/quality-report.*` rather than `/api/v1/report.*`:
 * the notification digest already owns `/api/v1/report.html`, and Hono answers with the first
 * matching handler, so a second registration there would be silently unreachable. The
 * project-scoped addresses have no such collision.
 *
 * The route is a thin host: it reads the cockpit, hands it to {@link buildQualityReport}, and
 * renders. A project that does not exist is a 404 (the same answer every other project route
 * gives); a reader failure is not converted into "not measured".
 */
export interface ReportRouteOptions extends ProjectRegistryServiceOptions {
  access: CallerResolver;
  /** A seam for tests, and for an install that composes a richer reader later. */
  reportFor?: (
    projectId: string | null,
    endpoint: string,
    window: CockpitWindow,
  ) => Promise<QualityReport>;
  now?: () => Date;
}

const ReportQuerySchema = z.object({
  window: CockpitWindowSchema.default('7d'),
  download: z.enum(['0', '1']).optional(),
});

type Format = 'html' | 'csv' | 'json' | 'pdf';

const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function fileName(scope: string, format: Format, generatedAt: string): string {
  const safe =
    scope
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 40) || 'install';
  return `lupin-quality-${safe}-${generatedAt.slice(0, 10)}.${format}`;
}

export function createReportRoutes(options: ReportRouteOptions): Hono {
  const app = new Hono();
  const viewer = requireRole('viewer', options.access);
  const now = options.now ?? (() => new Date());

  const build =
    options.reportFor ??
    (async (
      projectId: string | null,
      endpoint: string,
      window: CockpitWindow,
    ): Promise<QualityReport> => {
      if (projectId !== null) {
        // A project that is not this tenant's is a 404, not an empty report.
        await getProject(options, projectId);
      }
      const reading = await cockpit(options, {
        ...(projectId === null ? {} : { projectId }),
        window,
      });
      return buildQualityReport({
        scope: projectId === null ? 'install' : 'project',
        projectId,
        generatedAt: now().toISOString(),
        endpoint,
        cockpit: {
          status: reading.overall.status,
          score: reading.overall.score,
          dataAge: null,
          window,
          observedAt: reading.generatedAt,
        },
        // The pulse owns a seven-day comparison and needs the execution store; this route
        // does not construct one, so the section says not measured rather than inventing a
        // direction from the cockpit's different question.
        pulse: null,
      });
    });

  const serve = async (
    projectId: string | null,
    format: Format,
    endpoint: string,
    context: Context,
  ): Promise<Response> => {
    const parsed = ReportQuerySchema.safeParse(context.req.query());
    if (!parsed.success) {
      return invalidRequest(context, 'Invalid report query', parsed.error.issues);
    }
    const query = parsed.data;
    const report = await build(projectId, endpoint, query.window);
    const name = fileName(projectId ?? 'install', format, report.generatedAt);
    const headers: Record<string, string> = {
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
    };
    if (query.download === '1') {
      headers['content-disposition'] = `attachment; filename="${name}"`;
    }
    const types = {
      html: 'text/html; charset=utf-8',
      csv: 'text/csv; charset=utf-8',
      json: 'application/json; charset=utf-8',
      pdf: 'application/pdf',
    } as const;
    const bodies = {
      html: (value: QualityReport) => renderQualityReportHtml(value),
      csv: (value: QualityReport) => renderQualityReportCsv(value),
      json: (value: QualityReport) => renderQualityReportJson(value),
      pdf: (value: QualityReport) => renderQualityReportPdf(value),
    } as const;
    return new Response(bodies[format](report), {
      status: 200,
      headers: { ...headers, 'content-type': types[format] },
    });
  };

  const serveProof = async (
    projectId: string | null,
    endpoint: string,
    context: Context,
  ): Promise<Response> => {
    const parsed = ReportQuerySchema.safeParse(context.req.query());
    if (!parsed.success) {
      return invalidRequest(context, 'Invalid report query', parsed.error.issues);
    }
    const report = await build(projectId, endpoint, parsed.data.window);
    return context.json(
      buildProof({
        kind: 'quality-report',
        subjectId: projectId ?? 'install',
        generatedAt: report.generatedAt,
        expiresAt: null,
        issuer: 'lupin',
        payload: report,
      }),
    );
  };

  // Explicit literals, one per address: the OpenAPI generator reads route strings, and a
  // template literal in a loop became `/api/v1/report.${format}` in the published contract.
  app.get('/api/v1/quality-report.html', viewer, (c) =>
    serve(null, 'html', '/api/v1/quality-report', c),
  );
  app.get('/api/v1/quality-report.csv', viewer, (c) =>
    serve(null, 'csv', '/api/v1/quality-report', c),
  );
  app.get('/api/v1/quality-report.json', viewer, (c) =>
    serve(null, 'json', '/api/v1/quality-report', c),
  );
  app.get('/api/v1/quality-report.pdf', viewer, (c) =>
    serve(null, 'pdf', '/api/v1/quality-report', c),
  );
  app.get('/api/v1/quality-report.proof.json', viewer, (c) =>
    serveProof(null, '/api/v1/quality-report', c),
  );
  app.get('/api/v1/projects/:id/report.html', viewer, (c) => {
    const projectId = c.req.param('id') ?? '';
    return serve(projectId, 'html', `/api/v1/projects/${encodeURIComponent(projectId)}/report`, c);
  });
  app.get('/api/v1/projects/:id/report.csv', viewer, (c) => {
    const projectId = c.req.param('id') ?? '';
    return serve(projectId, 'csv', `/api/v1/projects/${encodeURIComponent(projectId)}/report`, c);
  });
  app.get('/api/v1/projects/:id/report.json', viewer, (c) => {
    const projectId = c.req.param('id') ?? '';
    return serve(projectId, 'json', `/api/v1/projects/${encodeURIComponent(projectId)}/report`, c);
  });
  app.get('/api/v1/projects/:id/report.pdf', viewer, (c) => {
    const projectId = c.req.param('id') ?? '';
    return serve(projectId, 'pdf', `/api/v1/projects/${encodeURIComponent(projectId)}/report`, c);
  });
  app.get('/api/v1/projects/:id/report.proof.json', viewer, (c) => {
    const projectId = c.req.param('id') ?? '';
    return serveProof(projectId, `/api/v1/projects/${encodeURIComponent(projectId)}/report`, c);
  });

  return app;
}
