import { ButtonLink, EmptyState } from '@lupin/ui';

/** An address that matches no page: said plainly, with the one way out. */
export function NotFound() {
  return (
    <EmptyState
      headingLevel={2}
      data-testid="not-found"
      title="This page does not exist"
      description="The address may be mistyped, or the page has moved."
      action={<ButtonLink href="/dashboard/now">Go to Home</ButtonLink>}
    />
  );
}
