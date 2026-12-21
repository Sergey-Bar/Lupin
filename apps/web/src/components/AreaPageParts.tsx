import React from 'react';
import { PageHeader } from './kit.js';
import type { AreaItem } from './AreaPage.js';

/** A verdict that repeats the first item's title says it twice; a count says more. */
export function verdictLine(verdict: string, first: AreaItem | undefined, needing: number): string {
  if (first === undefined || verdict !== first.title) return verdict;
  return needing === 1 ? 'One thing needs you.' : `${String(needing)} things need you.`;
}

export function AreaHeader({
  title,
  actions,
  subtitle,
}: {
  title: string;
  actions?: React.ReactNode;
  subtitle?: React.ReactNode;
}): React.ReactElement {
  return (
    <PageHeader
      title={title}
      {...(actions === undefined ? {} : { actions })}
      {...(subtitle === undefined ? {} : { subtitle })}
    />
  );
}

export function AreaVerdict({
  hero,
  verdict,
  first,
  needing,
}: {
  hero?: React.ReactNode;
  verdict: string;
  first: AreaItem | undefined;
  needing: number;
}): React.ReactElement | null {
  if (hero !== undefined) return null;
  return (
    <p data-testid="area-verdict" className="text-lg text-fg-muted">
      {verdictLine(verdict, first, needing)}
    </p>
  );
}

export function AreaNotices({
  actionFailure,
  notice,
}: {
  actionFailure: string | null;
  notice: string | null;
}): React.ReactElement {
  return (
    <>
      {actionFailure && (
        <p role="alert" className="text-sm text-danger">
          {actionFailure}
        </p>
      )}
      {notice === null ? null : (
        <p role="status" className="text-sm text-success">
          {notice}
        </p>
      )}
    </>
  );
}
