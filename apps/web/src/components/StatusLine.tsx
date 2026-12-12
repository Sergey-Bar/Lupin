import React from 'react';
import { Button, ButtonLink, StatusDot } from '@lupin/ui';

/**
 * One big number, one sentence, one action.
 *
 * The page header pattern for the screens a person opens to decide what to do: the number
 * is the answer, the sentence says what it counts, and the action is the next step. Three
 * KPIs side by side ask the reader to compare; one asks them to act.
 */
export function StatusLine({
  value,
  sentence,
  tone,
  action,
  'data-testid': testId,
}: {
  value: string;
  sentence: string;
  tone: 'good' | 'caution' | 'bad';
  action?:
    | { label: string; onSelect: () => void; href?: undefined }
    | { label: string; href: string; onSelect?: undefined }
    | undefined;
  'data-testid'?: string;
}): React.ReactElement {
  return (
    <section
      aria-label="Status"
      data-testid={testId}
      className="flex flex-col gap-4 rounded-2xl surface-pane p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
    >
      <div className="flex items-center gap-4">
        {/* The value is ink, as on every status band; the colour is the mark alone. */}
        <StatusDot status={tone === 'caution' ? 'warn' : tone} className="h-3 w-3" />
        <span className="text-6xl font-semibold tabular-nums tracking-tight text-fg">{value}</span>
        <span className="text-base text-fg-muted">{sentence}</span>
      </div>
      {action === undefined ? null : action.href !== undefined ? (
        <ButtonLink href={action.href}>{action.label}</ButtonLink>
      ) : (
        <Button className="min-h-11" onClick={action.onSelect}>
          {action.label}
        </Button>
      )}
    </section>
  );
}
