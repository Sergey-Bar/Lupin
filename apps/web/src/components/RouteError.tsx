import { Button, EmptyState } from '@lupin/ui';

/**
 * A page that threw while opening: said in plain words with one way out, in place of the
 * router's raw red stack. The usual cause is a new build on the server whose code the open
 * tab has not loaded yet, which a reload fixes.
 */
export function RouteError({
  error,
  reload = () => window.location.reload(),
}: {
  error: unknown;
  reload?: () => void;
}) {
  const detail = error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" data-testid="route-error">
      <EmptyState
        headingLevel={2}
        title="This page could not open"
        description={`Reload to try again. The reason: ${detail}`}
        action={<Button onClick={reload}>Reload</Button>}
      />
    </div>
  );
}
