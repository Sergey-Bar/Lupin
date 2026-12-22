import { z } from 'zod/v4';

/**
 * The signed plugin and recipe marketplace catalog (plan 11.0 P2).
 *
 * `GET /api/v1/marketplace/catalog` returns the shipped catalog only after its Ed25519
 * signature verified and its recipes were checked against the plugins it carries. The digest
 * is the canonical-JSON digest the CLI records in `.lupin/recipes.json`, so a recipe installed
 * from the screen or from the CLI names the same catalog version.
 */
export const MarketplacePluginSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  permissions: z.array(z.string().min(1)),
  entry: z.string().min(1),
});
export type MarketplacePlugin = z.infer<typeof MarketplacePluginSchema>;

export const MarketplaceRecipeStepSchema = z.object({
  plugin: z.string().min(1),
  action: z.string().min(1).optional(),
});
export type MarketplaceRecipeStep = z.infer<typeof MarketplaceRecipeStepSchema>;

export const MarketplaceRecipeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  steps: z.array(MarketplaceRecipeStepSchema).min(1),
});
export type MarketplaceRecipe = z.infer<typeof MarketplaceRecipeSchema>;

export const MarketplaceCatalogSchema = z.object({
  version: z.number().int().positive(),
  plugins: z.array(MarketplacePluginSchema),
  recipes: z.array(MarketplaceRecipeSchema),
});
export type MarketplaceCatalog = z.infer<typeof MarketplaceCatalogSchema>;

export const MarketplaceCatalogResponseSchema = z.object({
  verified: z.literal(true),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  catalog: MarketplaceCatalogSchema,
});
export type MarketplaceCatalogResponse = z.infer<typeof MarketplaceCatalogResponseSchema>;
