import React from 'react';
import { PageBody, PageFrame, PageHeader } from './kit.js';

/**
 * A whole screen: the frame, its title and the body, in every state.
 *
 * A screen that is still loading, or whose read failed, is still that screen: it keeps its
 * name and its place in the outline. The alternative - returning a bare skeleton or one
 * sentence - renders a `<main>` with no heading, and an empty page passes an axe or overflow
 * check trivially. The ready state and the state before it share this shell, so neither can
 * drift from the other.
 *
 * Its own file rather than a fifth export of `kit.tsx`: the component-size ratchet holds
 * `kit.tsx` below 600 lines, and a screen wrapper that nine routes import is a component,
 * not a primitive.
 */
export function PageShell({
  title,
  children,
  testId,
}: {
  title: string;
  children: React.ReactNode;
  testId?: string;
}): React.ReactElement {
  return (
    <PageFrame data-testid={testId}>
      <PageHeader title={title} />
      <PageBody className="gap-4">{children}</PageBody>
    </PageFrame>
  );
}
