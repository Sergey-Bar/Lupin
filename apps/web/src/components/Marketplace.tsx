import React from 'react';
import { Badge, ErrorState, LoadingState } from '@lupin/ui';
import type { MarketplaceCatalogResponse } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import type { SettingsClient } from '../lib/settings-client.js';
import { Bdi, UserText } from './Bidi.js';
import { CopyButton, PageBody, PageFrame, PageHeader, Panel } from './kit.js';

function installCommand(recipeId: string): string {
  return `lupin recipe add ${recipeId}`;
}

/**
 * The marketplace: the signed catalog this install carries, the permissions each plugin asks
 * for and the CLI command that installs a recipe. The screen reads; installation happens in
 * the CLI, which checks the same signature and records the catalog digest in the project.
 */
export function MarketplacePage({ client }: { client: SettingsClient }): React.ReactElement {
  const resource = useResource<MarketplaceCatalogResponse>(
    () => client.getMarketplaceCatalog(),
    [client],
  );

  if (resource.status === 'loading') {
    return (
      <PageFrame>
        <PageHeader title="Marketplace" />
        <LoadingState data-testid="marketplace-loading" label="marketplace" />
      </PageFrame>
    );
  }
  if (resource.status === 'error') {
    return (
      <PageFrame>
        <PageHeader title="Marketplace" />
        <ErrorState
          data-testid="marketplace-error"
          title="Could not load the marketplace"
          description="Lupin did not return a verified plugin catalog. Try again in a moment."
          detail={resource.detail ?? resource.message}
        />
      </PageFrame>
    );
  }

  const { catalog, digest } = resource.value;
  return (
    <PageFrame data-testid="marketplace-page">
      <PageHeader
        title="Marketplace"
        subtitle="The signed plugin and recipe catalog this install carries. Install a recipe from the CLI; it verifies the same signature and records the catalog digest."
      />
      <PageBody>
        <Panel title="Catalog">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">Signature verified</Badge>
              <Badge variant="outline">Sandboxed runtime</Badge>
              <Badge variant="outline">{catalog.plugins.length} plugins</Badge>
              <Badge variant="outline">{catalog.recipes.length} recipes</Badge>
            </div>
            <p className="text-sm text-fg-muted">
              Catalog version {catalog.version} · digest{' '}
              <code data-testid="marketplace-digest" className="text-xs break-all">
                {digest}
              </code>
            </p>
          </div>
        </Panel>
        <Panel title="Plugins">
          <ul className="flex flex-col gap-3">
            {catalog.plugins.map((plugin) => (
              <li
                key={plugin.id}
                data-testid={`marketplace-plugin-${plugin.id}`}
                className="flex flex-col gap-1"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <UserText className="text-sm font-medium text-fg">{plugin.name}</UserText>
                  <Badge variant="secondary">
                    <Bdi>v{plugin.version}</Bdi>
                  </Badge>
                  {plugin.permissions.map((permission) => (
                    <Badge key={permission} variant="outline">
                      <Bdi>{permission}</Bdi>
                    </Badge>
                  ))}
                </div>
                <p className="text-xs text-fg-muted">
                  <Bdi>{plugin.id}</Bdi> (<Bdi>{plugin.entry}</Bdi>)
                </p>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Recipes">
          <ul className="flex flex-col gap-3">
            {catalog.recipes.map((recipe) => (
              <li
                key={recipe.id}
                data-testid={`marketplace-recipe-${recipe.id}`}
                className="flex flex-col gap-1"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {recipe.name === undefined ? (
                    <Bdi className="text-sm font-medium text-fg">{recipe.id}</Bdi>
                  ) : (
                    <UserText className="text-sm font-medium text-fg">{recipe.name}</UserText>
                  )}
                  <Bdi className="text-xs text-fg-muted">{recipe.id}</Bdi>
                  <CopyButton
                    text={installCommand(recipe.id)}
                    label={`${recipe.name ?? recipe.id} install command`}
                  />
                </div>
                <ol className="flex list-decimal flex-col gap-1 ps-4 text-xs text-fg-muted">
                  {recipe.steps.map((step, index) => (
                    <li key={`${step.plugin}-${String(index)}`}>
                      <Bdi>{step.plugin}</Bdi>
                      {step.action === undefined ? (
                        ''
                      ) : (
                        <>
                          {' · '}
                          <Bdi>{step.action}</Bdi>
                        </>
                      )}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        </Panel>
      </PageBody>
    </PageFrame>
  );
}
