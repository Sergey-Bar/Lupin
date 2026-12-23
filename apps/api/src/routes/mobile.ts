import { Hono } from 'hono';
import {
  DeviceMatrixSchema,
  normalizeDeviceMatrix,
  type MobileMatrixValidationResponse,
  type MobileProvidersResponse,
} from '@lupin/shared-contracts';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { requireRole, type CallerResolver } from '../http/roles.js';
import { deviceCloudProviders, deviceMatrixPreview } from '../services/device-clouds.js';

/**
 * Mobile device matrix validation (plan 11.0 P4).
 *
 * Read-only over the request: no row is stored and no provider is called. The matrix is
 * checked against the contract and each device is paired with its provider's Appium hub and
 * W3C capabilities. Starting a paid device session still needs a provider credential the
 * operator supplies to the runner, and `quality.mobile` stays deferred until a recorded run.
 */
export interface MobileRouteOptions {
  access: CallerResolver;
}

export function createMobileRoutes(options: MobileRouteOptions): Hono {
  const app = new Hono();
  const viewer = requireRole('viewer', options.access);

  app.get('/api/v1/mobile/providers', viewer, (context) => {
    const body: MobileProvidersResponse = { providers: [...deviceCloudProviders()] };
    return context.json(body);
  });

  app.post('/api/v1/mobile/matrix/validate', viewer, async (context) => {
    const raw: unknown = await context.req.json().catch(() => undefined);
    const parsed = DeviceMatrixSchema.safeParse(raw);
    if (!parsed.success) {
      throw new DomainError(
        ErrorCode.INVALID_REQUEST_BODY,
        'A device matrix needs version 1, a supported framework, an app and supported devices',
        { details: { issues: parsed.error.issues } },
      );
    }
    const matrix = normalizeDeviceMatrix(parsed.data);
    const body: MobileMatrixValidationResponse = {
      matrix,
      previews: deviceMatrixPreview(matrix),
    };
    return context.json(body);
  });

  return app;
}
