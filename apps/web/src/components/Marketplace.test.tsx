/// <reference types="vitest/globals" />
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { settingsClient } from '../test-utils.js';
import { MarketplacePage } from './Marketplace.js';

const catalog = {
  verified: true as const,
  digest: `sha256:${'b'.repeat(64)}`,
  catalog: {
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
  },
};

describe('the marketplace page', () => {
  it('shows the verified catalog, plugin permissions and recipe install command', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const client = settingsClient({ getMarketplaceCatalog: vi.fn(async () => catalog) });
    render(<MarketplacePage client={client} />);
    await waitFor(() => expect(screen.getByTestId('marketplace-page')).toBeInTheDocument());
    expect(screen.getByRole('heading', { level: 1, name: 'Marketplace' })).toBeInTheDocument();
    expect(screen.getByText('Signature verified')).toBeInTheDocument();
    expect(screen.getByTestId('marketplace-digest')).toHaveTextContent(catalog.digest);
    const plugin = screen.getByTestId('marketplace-plugin-lupin.junit-reporter');
    expect(plugin).toHaveTextContent('JUnit reporter');
    expect(plugin).toHaveTextContent('artifact:write');
    expect(plugin).toHaveTextContent('reporters/junit.mjs');
    const recipe = screen.getByTestId('marketplace-recipe-recipe.smoke-before-merge');
    expect(recipe).toHaveTextContent('Smoke tests before merge');
    expect(recipe).toHaveTextContent('lupin.junit-reporter · publish');
    fireEvent.click(
      screen.getByRole('button', { name: /Smoke tests before merge install command/ }),
    );
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('lupin recipe add recipe.smoke-before-merge'),
    );
  });

  it('falls back to the recipe id and omits a step with no action', async () => {
    const client = settingsClient({
      getMarketplaceCatalog: vi.fn(async () => ({
        verified: true as const,
        digest: catalog.digest,
        catalog: {
          version: 1,
          plugins: catalog.catalog.plugins,
          recipes: [{ id: 'recipe.plain', steps: [{ plugin: 'lupin.junit-reporter' }] }],
        },
      })),
    });
    render(<MarketplacePage client={client} />);
    const recipe = await screen.findByTestId('marketplace-recipe-recipe.plain');
    expect(recipe).toHaveTextContent('recipe.plain');
    expect(recipe).toHaveTextContent('lupin.junit-reporter');
    expect(recipe).not.toHaveTextContent('·');
  });

  it('shows the error state when the API cannot serve a verified catalog', async () => {
    const client = settingsClient({
      getMarketplaceCatalog: vi.fn(async () => {
        throw Object.assign(new Error('catalog failed verification'), { detail: 'bad signature' });
      }),
    });
    render(<MarketplacePage client={client} />);
    expect(await screen.findByTestId('marketplace-error')).toBeInTheDocument();
  });
});
