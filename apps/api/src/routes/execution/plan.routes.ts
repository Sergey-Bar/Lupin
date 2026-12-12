import { Hono } from 'hono';
import { planRun } from '@lupin/projects';
import { DomainError } from '../../errors/domain-error.js';
import { PlanRunSchema } from './schemas.js';
import { parseBody } from './shared.js';
import type { ExecutionRouteContext } from './shared.js';

/**
 * The plan a run would execute, before anything runs.
 *
 * This is a read: it derives the steps from detection and the recipe catalog and starts no
 * work. `detected` is the scan's own shape, so a caller that has just read
 * `GET /api/v1/projects/:id/scan` can hand the result back without a second detection
 * implementation; a caller with nothing detected gets the catalog's executable default.
 */
export function registerPlanRoutes(app: Hono, _context: ExecutionRouteContext): void {
  app.post('/api/v1/runs/plan', async (c) => {
    const parsed = await parseBody(c, PlanRunSchema);
    if (!parsed) throw new DomainError('INVALID_RUN', 'Run plan request is invalid');
    return c.json(
      planRun(
        { detected: parsed.detected ?? [] },
        {
          ...(parsed.include === undefined ? {} : { include: parsed.include }),
          ...(parsed.exclude === undefined ? {} : { exclude: parsed.exclude }),
        },
      ),
    );
  });
}
