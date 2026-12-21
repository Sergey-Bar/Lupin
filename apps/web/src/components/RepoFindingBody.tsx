import React from 'react';
import type { HealthFinding } from '@lupin/shared-contracts';
import { ago } from '../lib/health-view.js';

export function FindingBody({ finding }: { finding: HealthFinding }): React.ReactElement {
  return (
    <>
      <p className="whitespace-pre-wrap text-pretty">{finding.message}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
        <dt className="text-fg-muted">Location</dt>
        <dd className="break-all tabular-nums">
          {finding.path ?? '—'}
          {finding.line === null ? '' : `:${String(finding.line)}`}
        </dd>
        <dt className="text-fg-muted">First seen</dt>
        <dd>{ago(finding.firstSeenAt)}</dd>
        <dt className="text-fg-muted">Last seen</dt>
        <dd>{ago(finding.lastSeenAt)}</dd>
        <dt className="text-fg-muted">Owner</dt>
        <dd>{finding.owner ?? 'Unowned'}</dd>
        {finding.triageReason === null ? null : (
          <>
            <dt className="text-fg-muted">Decision</dt>
            <dd>
              {finding.triageReason}
              {finding.triageExpiresAt === null
                ? ''
                : ` · until ${finding.triageExpiresAt.slice(0, 10)}`}
            </dd>
          </>
        )}
      </dl>
      {finding.helpUri === null ? null : (
        <a
          href={finding.helpUri}
          target="_blank"
          rel="noreferrer"
          className="inline-block underline decoration-border-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
        >
          How to fix — the rule's own documentation
        </a>
      )}
    </>
  );
}
