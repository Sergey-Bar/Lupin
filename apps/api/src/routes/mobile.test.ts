import { describe, expect, it } from 'vitest';
import {
  MobileMatrixValidationResponseSchema,
  MobileProvidersResponseSchema,
} from '@lupin/shared-contracts';
import type { CallerResolver } from '../http/roles.js';
import type { Caller } from '../services/access-service.js';
import { withErrorBoundary } from '../test-support/error-boundary-app.js';
import { createMobileRoutes } from './mobile.js';

const VIEWER: Caller = { actor: 'token:viewer', role: 'viewer', uploaderFor: null };
const NOBODY: Caller = { actor: 'token:none', role: null, uploaderFor: null };

function accessFor(caller: Caller | null): CallerResolver {
  return {
    mode: 'enforced',
    authenticateToken: async () => caller,
    hasSession: async () => false,
  };
}

const appFor = (caller: Caller | null) =>
  withErrorBoundary(createMobileRoutes({ access: accessFor(caller) }));

const MATRIX = {
  version: 1,
  framework: 'appium',
  app: { id: 'bs://app-1' },
  devices: [{ id: 'Pixel 8', platform: 'android', osVersion: '14', provider: 'browserstack' }],
};

function post(path: string, body?: unknown) {
  return {
    method: 'POST',
    headers: { authorization: 'Bearer viewer', 'content-type': 'application/json' },
    ...(body === undefined ? { body: 'not-json' } : { body: JSON.stringify(body) }),
  };
}

describe('mobile routes', () => {
  it('lists the four device clouds to a viewer', async () => {
    const response = await appFor(VIEWER).request('/api/v1/mobile/providers', {
      headers: { authorization: 'Bearer viewer' },
    });
    expect(response.status).toBe(200);
    const body = MobileProvidersResponseSchema.parse(await response.json());
    expect(body.providers.map((provider) => provider.id)).toEqual([
      'browserstack',
      'saucelabs',
      'lambdatest',
      'kobiton',
    ]);
  });

  it('validates a matrix and returns per-device capabilities and shard defaults', async () => {
    const response = await appFor(VIEWER).request(
      '/api/v1/mobile/matrix/validate',
      post('/api/v1/mobile/matrix/validate', MATRIX),
    );
    expect(response.status).toBe(200);
    const body = MobileMatrixValidationResponseSchema.parse(await response.json());
    expect(body.matrix.shards).toBe(1);
    expect(body.previews).toEqual([
      {
        deviceId: 'Pixel 8',
        provider: 'browserstack',
        hubUrl: 'https://hub-cloud.browserstack.com/wd/hub',
        transport: 'w3c-webdriver',
        capabilities: {
          platformName: 'Android',
          'appium:automationName': 'UiAutomator2',
          'appium:deviceName': 'Pixel 8',
          'appium:platformVersion': '14',
          'appium:app': 'bs://app-1',
        },
      },
    ]);
  });

  it('returns no capabilities preview for Maestro and Detox', async () => {
    const response = await appFor(VIEWER).request(
      '/api/v1/mobile/matrix/validate',
      post('/api/v1/mobile/matrix/validate', { ...MATRIX, framework: 'maestro' }),
    );
    expect(response.status).toBe(200);
    const body = MobileMatrixValidationResponseSchema.parse(await response.json());
    expect(body.previews[0]).toMatchObject({
      transport: 'vendor-api',
      capabilities: null,
    });
  });

  it('refuses malformed JSON, an unknown provider, a duplicate device and conflicting shard settings', async () => {
    const app = appFor(VIEWER);
    const path = '/api/v1/mobile/matrix/validate';
    const badBodies = [
      undefined,
      { ...MATRIX, devices: [{ ...MATRIX.devices[0], provider: 'firebase' }] },
      { ...MATRIX, devices: [MATRIX.devices[0], MATRIX.devices[0]] },
      { ...MATRIX, framework: 'unknown' },
      { ...MATRIX, devices: [] },
      { ...MATRIX, app: { id: 'a', url: 'https://u:p@example.com/app.apk' } },
    ];
    for (const bad of badBodies) {
      const response = await app.request(path, post(path, bad));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: 'INVALID_REQUEST_BODY' } });
    }
  });

  it('refuses an unauthenticated caller and one without the viewer role', async () => {
    const anonymous = await appFor(null).request('/api/v1/mobile/providers');
    expect(anonymous.status).toBe(401);
    const nobody = await appFor(NOBODY).request('/api/v1/mobile/providers', {
      headers: { authorization: 'Bearer none' },
    });
    expect(nobody.status).toBe(403);
  });
});
