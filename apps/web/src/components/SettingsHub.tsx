import { Link } from '@tanstack/react-router';
import { navTree } from '../route-manifest.js';
import { useViewerRoleRead } from '../hooks/useViewerRole.js';
import { NavigationIcon } from './NavigationIcon.js';

/** Use the same permission-filtered destinations as the shell. */
export function SettingsHub() {
  const viewer = useViewerRoleRead();
  const pages = navTree(viewer.role).find((group) => group.id === 'settings')?.pages ?? [];
  return (
    <section aria-label="Workspace settings" className="space-y-4 xl:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold">Your workspace</h2>
          <p className="text-sm text-fg-muted">
            Connect projects, manage providers and configure how Lupin works.
          </p>
        </div>
        <Link
          to="/dashboard/setup"
          className="inline-flex items-center rounded-lg border border-border px-4 py-2 text-sm text-accent hover:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-border-focus"
        >
          <NavigationIcon id="settings" />
          Open setup guide
        </Link>
      </div>
      {viewer.failed ? (
        <button
          type="button"
          onClick={viewer.retry}
          className="text-sm text-accent focus-visible:outline-2 focus-visible:outline-border-focus"
        >
          Could not load available settings. Try again
        </button>
      ) : null}
      <nav
        aria-label="Settings categories"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
      >
        {pages
          .filter((page) => page.path !== '/dashboard/settings')
          .map((page) => (
            <Link
              key={page.id}
              to={page.path}
              className="flex min-h-14 items-center rounded-lg border border-border bg-surface-raised px-4 py-3 text-sm font-medium hover:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-border-focus"
            >
              <NavigationIcon id={page.id} />
              {page.label}
            </Link>
          ))}
      </nav>
    </section>
  );
}
