import { describe, expect, it } from 'vitest';
import {
  MarketplaceCatalogResponseSchema,
  MarketplaceCatalogSchema,
  MarketplaceRecipeSchema,
} from './marketplace.js';

const catalog = {
  version: 1,
  plugins: [
    {
      id: 'lupin.junit-reporter',
      name: 'JUnit reporter',
      version: '1.0.0',
      permissions: ['artifact:write'],
      entry: 'reporters/junit.mjs',
    },
  ],
  recipes: [
    {
      id: 'recipe.smoke-before-merge',
      name: 'Smoke tests before merge',
      steps: [{ plugin: 'lupin.junit-reporter', action: 'publish' }],
    },
  ],
};

describe('marketplace catalog contracts', () => {
  it('accepts a signed catalog response with a sha256 digest', () => {
    const parsed = MarketplaceCatalogResponseSchema.parse({
      verified: true,
      digest: `sha256:${'a'.repeat(64)}`,
      catalog,
    });
    expect(parsed.catalog.recipes[0]?.steps[0]).toEqual({
      plugin: 'lupin.junit-reporter',
      action: 'publish',
    });
    expect(MarketplaceCatalogSchema.parse(catalog)).toEqual(catalog);
  });

  it('refuses an unverified response, a short digest, and a recipe without steps', () => {
    expect(
      MarketplaceCatalogResponseSchema.safeParse({
        verified: false,
        digest: `sha256:${'a'.repeat(64)}`,
        catalog,
      }).success,
    ).toBe(false);
    expect(
      MarketplaceCatalogResponseSchema.safeParse({
        verified: true,
        digest: 'sha256:not-a-digest',
        catalog,
      }).success,
    ).toBe(false);
    expect(MarketplaceRecipeSchema.safeParse({ id: 'recipe.empty', steps: [] }).success).toBe(
      false,
    );
    expect(MarketplaceCatalogSchema.safeParse({ ...catalog, plugins: [{ id: 'p' }] }).success).toBe(
      false,
    );
  });

  it('allows a step with no action, matching the catalog signature shape', () => {
    expect(
      MarketplaceRecipeSchema.parse({ id: 'recipe.one', steps: [{ plugin: 'p' }] }).steps,
    ).toEqual([{ plugin: 'p' }]);
  });
});
