import { Link } from '@tanstack/react-router';
import { ChevronRight } from '@lupin/ui';
import { navTree } from '../route-manifest.js';
import { useViewerRoleRead } from '../hooks/useViewerRole.js';
import { NavigationIcon } from './NavigationIcon.js';

/**
 * Use the same permission-filtered destinations as the shell. A phone's menu only: from `lg` the
 * sidebar lists every settings page, and a second list beside it is the same menu twice.
 */
export function SettingsHub() {
  const viewer = useViewerRoleRead();
  const pages =
    navTree(viewer.role, viewer.localOnly).find((group) => group.id === 'settings')?.pages ?? [];
  return (
    <section aria-label="Workspace settings" className="space-y-4 lg:hidden xl:col-span-2">
      {/* No setup link here: the setup line on this page is the one place that asks. */}
      <h2 className="text-xl font-semibold tracking-tight">Workspace</h2>
      {viewer.failed ? (
        <button
          type="button"
          onClick={viewer.retry}
          className="text-sm text-accent focus-visible:outline-2 focus-visible:outline-border-focus"
        >
          Could not load available settings. Try again
        </button>
      ) : null}
      {/* One grouped list, as iOS Settings draws it: a tinted icon, the name, a chevron. */}
      <nav
        aria-label="Settings categories"
        className="grid overflow-hidden rounded-2xl surface-pane p-1.5 sm:grid-cols-2 xl:grid-cols-3"
      >
        {pages
          .filter((page) => page.path !== '/dashboard/settings')
          .map((page) => (
            <Link
              key={page.id}
              to={page.path}
              className="group flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium hover:bg-fg/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-focus"
            >
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent"
              >
                <NavigationIcon id={page.id} className="shrink-0" />
              </span>
              <span className="min-w-0 flex-1 truncate">{page.label}</span>
              <ChevronRight
                size={16}
                aria-hidden="true"
                className="shrink-0 text-fg-muted transition-transform duration-100 group-hover:translate-x-0.5 motion-reduce:transition-none"
              />
            </Link>
          ))}
      </nav>
    </section>
  );
}
