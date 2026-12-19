import React from 'react';
import { Skeleton } from '@lupin/ui';
import type { CaseDetail } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { PageShell } from './PageShell.js';

/**
 * One manual case (QA OS W4): its steps, the automated tests linked to it, and the append-only
 * history. The history is the reason a case is soft-deleted rather than removed: a version
 * that was once executed is evidence, and editing the case must not rewrite it.
 */
export type CaseDetailSource = (caseId: string) => Promise<CaseDetail | null>;

export function CaseDetailView({
  caseId,
  load,
}: {
  caseId: string;
  load: CaseDetailSource;
}): React.ReactElement {
  const detail = useResource(() => load(caseId), [load, caseId]);
  if (detail.status === 'loading') {
    return (
      <PageShell title="Case" testId="case-detail-page">
        <Skeleton data-testid="case-detail-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (detail.status === 'error') {
    return (
      <PageShell title="Case" testId="case-detail-page">
        <p data-testid="case-detail-unread" role="status" className="text-sm text-fg-muted">
          Lupin could not read this case ({detail.message}).
        </p>
      </PageShell>
    );
  }
  const value = detail.value;
  if (value === null) {
    return (
      <PageShell title="Case" testId="case-detail-page">
        <p data-testid="case-detail-empty" role="status" className="text-sm text-fg-muted">
          No such case in this workspace.
        </p>
      </PageShell>
    );
  }
  const row = value.case;
  return (
    <PageShell title={row.title} testId="case-detail-page">
      <p className="text-sm text-fg-muted">
        {row.priority} | {row.type} | {row.status}
        {row.owner === null ? '' : ` | owner ${row.owner}`}
        {row.deletedAt === null ? '' : ` | deleted ${row.deletedAt.slice(0, 10)}`}
      </p>

      <section aria-label="Steps" data-testid="case-steps" className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">Steps</h2>
        {row.steps.length === 0 ? (
          <p className="text-sm text-fg-muted">This case has no steps yet.</p>
        ) : (
          <ol className="flex list-decimal flex-col gap-1 ps-5 text-sm">
            {row.steps.map((step, index) => (
              <li key={`${String(index)}:${step.action}`}>
                {step.action}
                {step.expected === undefined ? null : (
                  <span className="text-fg-muted"> - expected: {step.expected}</span>
                )}
              </li>
            ))}
          </ol>
        )}
        {row.expected === null ? null : (
          <p className="text-sm text-fg-muted">Expected: {row.expected}</p>
        )}
        {row.tags.length === 0 ? null : (
          <p className="text-sm text-fg-muted">Tags: {row.tags.join(', ')}</p>
        )}
      </section>

      <section
        aria-label="Automated tests"
        data-testid="case-automation"
        className="flex flex-col gap-1"
      >
        <h2 className="text-sm font-semibold">Automated tests</h2>
        {value.automationLinks.length === 0 ? (
          <p className="text-sm text-fg-muted">No automated test is linked to this case.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {value.automationLinks.map((link) => (
              <li key={link.testStableId}>{link.testStableId}</li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="History" data-testid="case-history" className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold">History</h2>
        <ul className="flex flex-col gap-1 text-sm text-fg-muted">
          {value.history.map((entry) => (
            <li key={entry.version}>
              Version {entry.version} | {entry.changedAt.slice(0, 10)}
              {entry.changedBy === null ? '' : ` | ${entry.changedBy}`}
              {entry.diff.length === 0
                ? ''
                : ` | changed ${entry.diff.map((change) => change.field).join(', ')}`}
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
}
