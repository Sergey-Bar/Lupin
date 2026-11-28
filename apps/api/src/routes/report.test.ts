import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { QualityReportSchema } from '@lupin/shared-contracts';
import { buildQualityReport } from '@lupin/reporting';
import { createErrorBoundary } from '../errors/boundary.js';
import type { CallerResolver } from '../http/roles.js';
import { createReportRoutes } from './report.js';

const open: CallerResolver = {
  mode: 'open',
  authenticateToken: async () => ({ actor: 'person', role: 'admin', uploaderFor: null }),
  hasSession: async () => false,
};

const report = buildQualityReport({
  scope: 'project',
  projectId: 'p-1',
  generatedAt: '2026-11-28T08:00:00.000Z',
  endpoint: '/api/v1/projects/p-1/report',
  findings: { byBand: { Critical: 1 }, mockCapabilities: 0, observedAt: null },
});

function harness() {
  const seen: Array<{ projectId: string | null; window: string }> = [];
  const { onError } = createErrorBoundary({
    log: () => undefined,
    reportError: () => undefined,
    requestId: () => 'NO_REQUEST',
  });
  const app = new Hono().onError(onError).route(
    '/',
    createReportRoutes({
      db: {} as never,
      workspaceId: 'ws-1',
      // The injected reader is the seam under test, so the repository view is never used.
      viewFor: () => ({}) as never,
      access: open,
      now: () => new Date('2026-11-28T08:00:00.000Z'),
      reportFor: async (projectId, _endpoint, window) => {
        seen.push({ projectId, window });
        return report;
      },
    }),
  );
  return { app, seen };
}

describe('the Quality & Health report routes', () => {
  it('serves HTML with a CSP that fetches nothing, and names the page as a file on request', async () => {
    const { app } = harness();
    const response = await app.request('/api/v1/projects/p-1/report.html?download=1');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/text\/html/u);
    expect(response.headers.get('content-security-policy')).toMatch(/default-src 'none'/u);
    expect(response.headers.get('content-disposition')).toMatch(
      /attachment; filename="lupin-quality-p-1-/u,
    );
    const body = await response.text();
    expect(body).toContain('<!doctype html>');
    expect(body).toContain('not measured');

    // The install-wide page is a different address, because the notification digest owns
    // `/api/v1/report.html`.
    const install = await app.request('/api/v1/quality-report.html?download=1');
    expect(install.status).toBe(200);
    expect(install.headers.get('content-disposition')).toMatch(
      /attachment; filename="lupin-quality-install-/u,
    );
  });

  it('serves CSV with a header row and no attachment unless asked', async () => {
    const { app } = harness();
    expect((await app.request('/api/v1/projects/p-1/report.csv')).status).toBe(200);
    const response = await app.request('/api/v1/quality-report.csv');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/text\/csv/u);
    expect(response.headers.get('content-disposition')).toBeNull();
    const body = await response.text();
    expect(body.startsWith('section,metric,value,unit,window,source,observed_at,measured')).toBe(
      true,
    );
  });

  it('serves the same model as JSON, parsed by its contract', async () => {
    const { app } = harness();
    const response = await app.request('/api/v1/quality-report.json');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/application\/json/u);
    expect(QualityReportSchema.safeParse(await response.json()).success).toBe(true);
  });

  it('passes the project id through, and null for the install-wide report', async () => {
    const { app, seen } = harness();
    await app.request('/api/v1/projects/p-9/report.json');
    await app.request('/api/v1/quality-report.json');
    expect(seen).toEqual([
      { projectId: 'p-9', window: '7d' },
      { projectId: null, window: '7d' },
    ]);
    await app.request('/api/v1/quality-report.json?window=release');
    expect(seen.at(-1)).toEqual({ projectId: null, window: 'release' });
  });

  it('answers 404 for a project that does not exist, rather than an empty report', async () => {
    const { onError } = createErrorBoundary({
      log: () => undefined,
      reportError: () => undefined,
      requestId: () => 'NO_REQUEST',
    });
    // The registry query finds no row; the route must surface that, not catch it.
    const db = {
      select: () => ({ from: () => ({ where: async () => [] }) }),
    } as never;
    const app = new Hono().onError(onError).route(
      '/',
      createReportRoutes({
        db,
        workspaceId: 'ws-1',
        viewFor: () => ({}) as never,
        access: open,
      }),
    );
    expect((await app.request('/api/v1/projects/missing/report.json')).status).toBe(404);
  });

  it('refuses a window it does not publish', async () => {
    const { app } = harness();
    expect((await app.request('/api/v1/quality-report.json?window=last-year')).status).toBe(400);
  });
});
