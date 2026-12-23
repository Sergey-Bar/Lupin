import { Hono } from 'hono';
import { catalogDigest, loadCatalog, type SignedCatalog } from '@lupin/plugin-sdk';
import type { MarketplaceCatalogResponse } from '@lupin/shared-contracts';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { requireRole, type CallerResolver } from '../http/roles.js';

/**
 * The read-only marketplace catalog (plan 11.0 P2).
 *
 * The catalog is installation-wide, not workspace data: it is the signed plugin and recipe set
 * shipped with the build. The route serves it only after the SDK has verified its Ed25519
 * signature and recipe-to-plugin references; a catalog that fails verification answers 503
 * rather than an empty list, because "no plugins" and "the catalog is untrustworthy" must not
 * look alike.
 */
export interface MarketplaceRouteOptions {
  access: CallerResolver;
  /** Directory holding catalog.json, catalog.sig and public-key.pem. Defaults to the shipped set. */
  catalogDirectory?: string;
}

function verifiedCatalog(directory?: string): SignedCatalog {
  try {
    return loadCatalog(directory);
  } catch (error) {
    throw new DomainError(
      ErrorCode.NOT_CONFIGURED,
      'The installed plugin catalog failed verification',
      {
        cause: error,
        callerSafe: true,
      },
    );
  }
}

export function createMarketplaceRoutes(options: MarketplaceRouteOptions): Hono {
  const app = new Hono();
  const viewer = requireRole('viewer', options.access);

  app.get('/api/v1/marketplace/catalog', viewer, (context) => {
    const catalog = verifiedCatalog(options.catalogDirectory);
    const body: MarketplaceCatalogResponse = {
      verified: true,
      digest: catalogDigest(catalog),
      catalog,
    };
    return context.json(body);
  });

  return app;
}
