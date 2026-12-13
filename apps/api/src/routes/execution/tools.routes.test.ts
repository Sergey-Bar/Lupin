import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { TOOL_RECIPES } from '@lupin/shared-contracts';
import { registerToolRoutes } from './tools.routes.js';
import type { ExecutionRouteContext } from './shared.js';

function app(): Hono {
  const target = new Hono();
  registerToolRoutes(target, {} as ExecutionRouteContext);
  return target;
}

describe('GET /api/v1/tools', () => {
  it('lists every recipe the install carries, at the level it declares', async () => {
    const response = await app().request('/api/v1/tools');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { tools: Array<Record<string, unknown>> };
    expect(body.tools.map((tool) => tool['id'])).toEqual(TOOL_RECIPES.map((recipe) => recipe.id));
    for (const tool of body.tools) {
      expect(typeof tool['support']).toBe('string');
      expect(typeof tool['category']).toBe('string');
      expect(typeof tool['network']).toBe('string');
    }
  });

  it('does not invent a last-run reading the install has not measured', async () => {
    const response = await app().request('/api/v1/tools');
    const body = (await response.json()) as { tools: Array<Record<string, unknown>> };
    for (const tool of body.tools) expect(tool).not.toHaveProperty('lastRun');
  });
});
