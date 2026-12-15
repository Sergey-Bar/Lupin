import React from 'react';
import { Skeleton } from '@lupin/ui';
import { useResource } from '../hooks/useResource.js';
import type { QualityDeskData } from '../lib/quality-desk-client.js';
import { PageShell } from './PageShell.js';

/**
 * The Quality Desk in the Tests area (QA OS W4): the cases that exist, the requirements they
 * trace to, the plans a release runs, and the exploratory sessions that found the gaps.
 *
 * Read-only by design on this screen: creating and executing a plan is an operator action the
 * API already serves, and a second write surface here would be a second place for who-may-do
 * what. The matrix names the gaps it cannot close instead of hiding them.
 */
export type QualityDeskSource = () => Promise<QualityDeskData | null>;

export function QualityDesk({ load }: { load: QualityDeskSource }): React.ReactElement {
  const desk = useResource(() => load(), [load]);
  if (desk.status === 'loading') {
    return (
      <PageShell title="Quality desk" testId="quality-desk-page">
        <Skeleton data-testid="quality-desk-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (desk.status === 'error') {
    return (
      <PageShell title="Quality desk" testId="quality-desk-page">
        <p data-testid="quality-desk-unread" role="status" className="text-sm text-fg-muted">
          Lupin could not read the Quality Desk ({desk.message}).
        </p>
      </PageShell>
    );
  }
  const value = desk.value;
  if (value === null) {
    return (
      <PageShell title="Quality desk" testId="quality-desk-page">
        <p className="text-sm text-fg-muted">
          No workspace is selected, so there is no desk to read.
        </p>
      </PageShell>
    );
  }

  const gaps = value.traceability.gaps;
  return (
    <PageShell title="Quality desk" testId="quality-desk-page">
      <section
        aria-label="Cases"
        data-testid="desk-cases"
        className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
      >
        <h2 className="text-base font-semibold">Cases ({value.cases.length})</h2>
        {value.cases.length === 0 ? (
          <p className="text-sm text-fg-muted">No manual case exists yet.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {value.cases.map((item) => (
              <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{item.title}</span>
                <span className="text-fg-muted">
                  {item.status} | {item.priority} | {item.tags.join(', ') || 'no tags'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label="Requirements traceability"
        data-testid="desk-traceability"
        className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
      >
        <h2 className="text-base font-semibold">
          Requirements ({value.traceability.requirements.length})
        </h2>
        {value.traceability.requirements.length === 0 ? (
          <p className="text-sm text-fg-muted">No requirement has been imported yet.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {value.traceability.requirements.map((requirement) => (
              <li key={requirement.id}>
                <p className="font-medium">
                  {requirement.title}{' '}
                  <span className="text-fg-muted">
                    ({requirement.source} {requirement.externalId})
                  </span>
                </p>
                {requirement.cases.length === 0 ? (
                  <p className="text-fg-muted">No case covers this requirement.</p>
                ) : (
                  <ul className="ms-4 flex flex-col gap-1 text-fg-muted">
                    {requirement.cases.map((item) => (
                      <li key={item.id}>
                        {item.title}: {item.latestResult ?? 'not run'}
                        {item.automatedTests.length === 0
                          ? ' | not automated'
                          : ` | automated: ${item.automatedTests.join(', ')}`}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
        <p data-testid="desk-gaps" className="text-xs text-fg-muted">
          Gaps: {gaps.requirementsWithoutCases.length} requirement(s) without a case,{' '}
          {gaps.casesWithoutRequirement.length} case(s) without a requirement,{' '}
          {gaps.casesWithoutResult.length} case(s) without a result.
        </p>
      </section>

      <section
        aria-label="Plans"
        data-testid="desk-plans"
        className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
      >
        <h2 className="text-base font-semibold">Plans ({value.plans.length})</h2>
        {value.plans.length === 0 ? (
          <p className="text-sm text-fg-muted">No test plan exists yet.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {value.plans.map((plan) => (
              <li key={plan.id}>
                {plan.name}: {plan.status}
                {plan.release === null ? '' : ` | ${plan.release}`}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-label="Exploratory sessions"
        data-testid="desk-exploratory"
        className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
      >
        <h2 className="text-base font-semibold">Exploratory sessions ({value.sessions.length})</h2>
        {value.sessions.length === 0 ? (
          <p className="text-sm text-fg-muted">No exploratory session has been recorded.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {value.sessions.map((session) => (
              <li key={session.id}>
                {session.charter}: {session.status}
                {session.durationMinutes === null ? '' : ` | ${session.durationMinutes} min`}
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageShell>
  );
}
