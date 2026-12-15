import { describe, expect, it } from 'vitest';
import { DashboardBodySchema, DashboardWidgetSchema } from './dashboard.js';

const BASE = { name: 'Release', slug: 'release', widgets: [] };

describe('the dashboard schema', () => {
  it('accepts a valid dashboard and its widgets', () => {
    const parsed = DashboardBodySchema.parse({
      ...BASE,
      widgets: [
        { id: 'w1', type: 'trend', title: 'Pass rate', metric: 'pass-rate' },
        { id: 'w2', type: 'markdown', title: 'Note', markdown: 'ship it' },
      ],
    });
    expect(parsed.widgets).toHaveLength(2);
    expect(
      DashboardWidgetSchema.parse({ id: 'w3', type: 'stat', title: 'Failures', metric: 'failing' })
        .type,
    ).toBe('stat');
  });

  it.each(['-release', 'release-', 're--lease', 'Release', 're lease', ''])(
    'refuses the slug %s',
    (slug) => {
      expect(DashboardBodySchema.safeParse({ ...BASE, slug }).success).toBe(false);
    },
  );

  it('refuses an unknown widget type and more than fifty widgets', () => {
    expect(DashboardWidgetSchema.safeParse({ id: 'w', type: 'canvas', title: 'x' }).success).toBe(
      false,
    );
    expect(
      DashboardBodySchema.safeParse({
        ...BASE,
        widgets: Array.from({ length: 51 }, (_, index) => ({
          id: `w${String(index)}`,
          type: 'stat',
          title: 'x',
        })),
      }).success,
    ).toBe(false);
  });
});
