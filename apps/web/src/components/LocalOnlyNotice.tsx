import React from 'react';
import { ButtonLink, EmptyState } from '@lupin/ui';
import { routeFor } from '../route-manifest.js';
import { PageBody, PageFrame, PageHeader } from './kit.js';

/**
 * What an old bookmark to a networked page says on a local-only install.
 *
 * The page is hidden from the navigation, not deleted, so a link from a message or a
 * bookmark still opens something that explains itself: the page's own title, why it is off,
 * the one setting that turns it on, and the way home.
 */
export function LocalOnlyNotice({ pathname }: { pathname: string }): React.ReactElement {
  const label = routeFor(pathname)?.label ?? 'This page';
  return (
    <PageFrame data-testid="local-only-notice">
      <PageHeader title={label} />
      <PageBody>
        <EmptyState
          headingLevel={2}
          title="Off on this install"
          description="This install keeps everything on this machine. To turn this page on, start Lupin with LUPIN_PROFILE=startup."
          action={<ButtonLink href="/dashboard/now">Go to Home</ButtonLink>}
        />
      </PageBody>
    </PageFrame>
  );
}
