import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MarketplaceCatalogResponseSchema } from '@lupin/shared-contracts';
import type { CallerResolver } from '../http/roles.js';
import type { Caller } from '../services/access-service.js';
import { withErrorBoundary } from '../test-support/error-boundary-app.js';
import { createMarketplaceRoutes } from './marketplace.js';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const VIEWER: Caller = { actor: 'token:viewer', role: 'viewer', uploaderFor: null };
const NOBODY: Caller = { actor: 'token:uploader', role: null, uploaderFor: null };

function accessFor(caller: Caller | null): CallerResolver {
  return {
    mode: 'enforced',
    authenticateToken: async () => caller,
    hasSession: async () => false,
  };
}

function appFor(caller: Caller | null, catalogDirectory?: string) {
  return withErrorBoundary(
    createMarketplaceRoutes({
      access: accessFor(caller),
      ...(catalogDirectory === undefined ? {} : { catalogDirectory }),
    }),
  );
}

describe('marketplace catalog route', () => {
  it('serves the verified shipped catalog with its digest to a viewer', async () => {
    const response = await appFor(VIEWER).request('/api/v1/marketplace/catalog', {
      headers: { authorization: 'Bearer viewer' },
    });
    expect(response.status).toBe(200);
    const body = MarketplaceCatalogResponseSchema.parse(await response.json());
    expect(body.verified).toBe(true);
    expect(body.catalog.plugins.length).toBeGreaterThanOrEqual(2);
    expect(body.catalog.recipes.length).toBeGreaterThanOrEqual(1);
    expect(body.digest).toMatch(/^sha256:[a-f0-9]{64}$/u);
  });

  it('refuses an unauthenticated caller and a caller without the viewer role', async () => {
    const anonymous = await appFor(null).request('/api/v1/marketplace/catalog');
    expect(anonymous.status).toBe(401);
    const nobody = await appFor(NOBODY).request('/api/v1/marketplace/catalog', {
      headers: { authorization: 'Bearer uploader' },
    });
    expect(nobody.status).toBe(403);
  });

  it('answers 503 when the installed catalog fails verification instead of an empty list', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'lupin-marketplace-'));
    temporary.push(directory);
    await writeFile(
      path.join(directory, 'catalog.json'),
      JSON.stringify({ version: 1, plugins: [], recipes: [] }),
    );
    await writeFile(path.join(directory, 'catalog.sig'), 'not-a-signature');
    await writeFile(path.join(directory, 'public-key.pem'), 'not-a-key');
    const response = await appFor(VIEWER, directory).request('/api/v1/marketplace/catalog', {
      headers: { authorization: 'Bearer viewer' },
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: {
        code: 'NOT_CONFIGURED',
        message: 'The installed plugin catalog failed verification',
      },
    });
  });
});
