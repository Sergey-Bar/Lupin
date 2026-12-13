import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createErrorBoundary } from '../../errors/boundary.js';
import { registerPlanRoutes } from './plan.routes.js';
import type { ExecutionRouteContext } from './shared.js';

function app(): Hono {
  const { onError } = createErrorBoundary({
    log: () => undefined,
    reportError: () => undefined,
    requestId: () => 'NO_REQUEST',
  });
  const target = new Hono().onError(onError);
  registerPlanRoutes(target, {} as ExecutionRouteContext);
  return target;
}

async function plan(body: unknown): Promise<Response> {
  return app().request('/api/v1/runs/plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/v1/runs/plan', () => {
  it('turns a detected stack into the recipes it can execute', async () => {
    const response = await plan({
      detected: [
        {
          id: 'k6',
          name: 'k6',
          capability: 'performance',
          evidence: 'package.json: k6',
        },
        {
          id: 'vitest',
          name: 'Vitest',
          capability: 'unit',
          evidence: 'package.json: vitest',
        },
      ],
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      steps: Array<{ recipeId: string }>;
      gaps: Array<{ toolId: string }>;
    };
    expect(body.steps.map((step) => step.recipeId)).toEqual(['k6-load', 'vitest']);
    expect(body.gaps).toEqual([]);
  });

  it('previews the catalog default for an empty body', async () => {
    const response = await plan({});
    expect(response.status).toBe(200);
    const body = (await response.json()) as { steps: unknown[] };
    expect(body.steps.length).toBeGreaterThan(0);
  });

  it('names an excluded tool and refuses a body it cannot read', async () => {
    const excluded = await plan({
      detected: [{ id: 'k6', name: 'k6', capability: 'performance', evidence: 'x' }],
      exclude: ['k6'],
    });
    const body = (await excluded.json()) as {
      steps: unknown[];
      excluded: Array<{ toolId: string }>;
    };
    expect(body.steps).toEqual([]);
    expect(body.excluded.map((gap) => gap.toolId)).toEqual(['k6']);

    const invalid = await plan({ detected: 'not-an-array' });
    expect(invalid.status).toBe(400);
  });
});
