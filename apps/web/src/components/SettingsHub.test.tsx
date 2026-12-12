import { render, screen } from '@testing-library/react';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';
import { SettingsHub } from './SettingsHub.js';

const viewer = vi.hoisted(() => ({ localOnly: false }));
vi.mock('../hooks/useViewerRole.js', () => ({
  useViewerRoleRead: () => ({
    role: 'admin',
    failed: false,
    settled: true,
    localOnly: viewer.localOnly,
    retry: () => undefined,
  }),
}));

function renderHub() {
  const rootRoute = createRootRoute({ component: () => <SettingsHub /> });
  const router = createRouter({ routeTree: rootRoute });
  router.update({ history: createMemoryHistory({ initialEntries: ['/dashboard/settings'] }) });
  return render(<RouterProvider router={router} />);
}

describe('the settings list', () => {
  it('is the phone’s menu only: on a wide screen the sidebar already lists every page', async () => {
    renderHub();
    const hub = await screen.findByRole('region', { name: 'Workspace settings' });
    expect(hub).toHaveClass('lg:hidden');
  });

  it('asks to finish setup in one place only, the setup line, never again as a link here', async () => {
    renderHub();
    await screen.findByRole('region', { name: 'Workspace settings' });
    expect(screen.queryByRole('link', { name: 'Open setup guide' })).toBeNull();
  });

  it('lists only the pages this install opens, as the sidebar does', async () => {
    viewer.localOnly = true;
    try {
      renderHub();
      const list = await screen.findByRole('navigation', { name: 'Settings categories' });
      // A local install hides the multi-user pages; the list must not offer them.
      expect(list).not.toHaveTextContent('Members');
    } finally {
      viewer.localOnly = false;
    }
  });
});
