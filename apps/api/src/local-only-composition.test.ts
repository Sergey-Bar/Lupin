import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * A `solo` API serves its pages without dialling out.
 *
 * The startup policy refuses a configured integration, but refusing configuration is not the
 * same claim as making no call: an adapter that is constructed and never asked anything is
 * still no call, and a route that quietly falls back to a public service would be one. This
 * imports the real composition root with a global `fetch` spy and asks the main routes for an
 * answer, which is the only way to see what the process actually does.
 *
 * `NODE_ENV=test` keeps the server from binding a port and allows the in-memory stores the
 * policy explicitly permits outside production.
 */
const original = { ...process.env };
let app: (typeof import('./index.js'))['app'];

const MAIN_ROUTES = [
  '/health',
  '/api/v1/health',
  '/api/v1/features',
  '/api/v1/agents',
  '/api/v1/integrations/maturity',
  '/api/v1/projects',
  '/api/v1/runs',
  '/api/v1/portfolio',
];

beforeAll(async () => {
  // Every variable that would configure an outbound service is absent: this is the install
  // the plan describes, not one with an integration that happens to be off.
  for (const key of Object.keys(process.env)) {
    if (
      key.startsWith('LUPIN_') ||
      key.startsWith('OIDC_') ||
      key.startsWith('GITHUB_') ||
      key.startsWith('SLACK_') ||
      key.startsWith('KILO_') ||
      key.startsWith('CF_ACCESS_')
    ) {
      delete process.env[key];
    }
  }
  process.env['NODE_ENV'] = 'test';
  process.env['LUPIN_PROFILE'] = 'solo';
  delete process.env['DATABASE_URL'];
  ({ app } = await import('./index.js'));
}, 180_000);

afterAll(() => {
  process.env = { ...original };
});

describe('the API composed for a local-only install', () => {
  it('answers every main route with making no outbound request', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('a local-only install must not call fetch');
    });
    vi.stubGlobal('fetch', fetchSpy);

    for (const route of MAIN_ROUTES) {
      const response = await app.request(route);
      expect(response.status, route).toBeLessThan(500);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('reports itself local-only, with every connector domain disabled', async () => {
    const body = (await (await app.request('/api/v1/features')).json()) as {
      localOnly: boolean;
      profile: string;
      integrations: Record<string, string>;
    };
    expect(body.profile).toBe('solo');
    expect(body.localOnly).toBe(true);
    expect(Object.values(body.integrations)).toContain('disabled');
  });
});
