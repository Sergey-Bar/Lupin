import React from 'react';
import { EmptyState } from '@lupin/ui';
import { routeFor } from '../route-manifest.js';

/**
 * What an old bookmark to a networked page says on a local-only install.
 *
 * The page is hidden from the navigation, not deleted, so a link from a message or a
 * bookmark still opens something that explains itself. It names the one setting that would
 * enable the feature rather than reporting the feature missing: on `LUPIN_PROFILE=solo` the
 * page is off on purpose, and an operator who wants it is one variable away from it.
 */
export function LocalOnlyNotice({ pathname }: { pathname: string }): React.ReactElement {
  const label = routeFor(pathname)?.label ?? 'This page';
  return (
    <div data-testid="local-only-notice">
      <EmptyState
        headingLevel={2}
        title={`${label} is off in local mode`}
        description={
          'This install runs with LUPIN_PROFILE=solo, which keeps everything on this machine ' +
          'and makes no outbound calls. Set LUPIN_PROFILE=startup to serve other people and ' +
          'enable this page, or go back to Home.'
        }
      />
    </div>
  );
}
