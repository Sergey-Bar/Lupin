import { Hono } from 'hono';
import { TOOL_RECIPES } from '@lupin/shared-contracts';
import type { ExecutionRouteContext } from './shared.js';

/**
 * The tool catalogue, as the install carries it.
 *
 * The Tools grid and `lupin tools` both read this: the level a tool is advertised at is the
 * level its recipe declares, and a `deferred` row answers with the reason the matrix gives
 * rather than disappearing. Nothing here is a last-run reading â€” that lives with the runs a
 * tool produced, so a missing reading stays missing rather than becoming a zero.
 */
export function registerToolRoutes(app: Hono, _context: ExecutionRouteContext): void {
  app.get('/api/v1/tools', (c) =>
    c.json({
      tools: TOOL_RECIPES.map((recipe) => ({
        id: recipe.id,
        category: recipe.category,
        backend: recipe.backend,
        support: recipe.support,
        network: recipe.network,
        version: recipe.version ?? null,
        image: recipe.image,
        healthcheck: recipe.healthcheck,
        timeoutSec: recipe.timeoutSec,
        evidence: recipe.evidence,
      })),
    }),
  );
}
