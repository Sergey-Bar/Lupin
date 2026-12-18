import React from 'react';
import { Input, Select, Skeleton } from '@lupin/ui';
import type { AlertEventsResponse, AlertRuleView } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { UserText } from './Bidi.js';
import { PageShell } from './PageShell.js';

/**
 * Alert rules and transitions (QA OS W6): add a rule on the Quality Index composite, and read
 * the events it produced.
 *
 * A rule fires once when the composite crosses its threshold and resolves once when it crosses
 * back; the list below is transitions, not samples. Writes are operator routes; the server
 * decides who may write, and a refused write is shown rather than swallowed.
 */
export interface AlertsApi {
  rules(projectId: string): Promise<AlertRuleView[]>;
  events(projectId: string): Promise<AlertEventsResponse>;
  create(body: {
    projectId: string;
    name: string;
    comparator: 'above' | 'below';
    threshold: number;
  }): Promise<AlertRuleView>;
}

function Unread({ message }: { message: string }): React.ReactElement {
  return (
    <p data-testid="alerts-unread" role="status" className="text-sm text-fg-muted">
      Lupin could not read the alerts ({message}).
    </p>
  );
}

const COMPARATORS = [
  { value: 'above', label: 'above' },
  { value: 'below', label: 'below' },
];

function AlertRuleForm({
  projectId,
  create,
  onAdded,
}: {
  projectId: string;
  create: AlertsApi['create'];
  onAdded: () => void;
}): React.ReactElement {
  const [name, setName] = React.useState('');
  const [comparator, setComparator] = React.useState<'above' | 'below'>('above');
  const [threshold, setThreshold] = React.useState('70');
  const [failure, setFailure] = React.useState<string | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFailure(null);
    const value = Number(threshold);
    if (threshold.trim() === '' || !Number.isFinite(value)) {
      setFailure('The threshold must be a number');
      return;
    }
    try {
      await create({ projectId, name, comparator, threshold: value });
      setName('');
      onAdded();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <>
      <form
        data-testid="alert-rule-form"
        onSubmit={(event) => void submit(event)}
        className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3"
      >
        <Input
          id="alert-name"
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
        <Select
          id="alert-comparator"
          label="Fires when the index is"
          value={comparator}
          onChange={(event) => setComparator(event.target.value === 'below' ? 'below' : 'above')}
          options={COMPARATORS}
          containerClassName="w-52"
        />
        <Input
          id="alert-threshold"
          label="Threshold"
          type="number"
          value={threshold}
          onChange={(event) => setThreshold(event.target.value)}
        />
        <button
          type="submit"
          data-testid="alert-rule-submit"
          className="rounded-md border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
        >
          Add rule
        </button>
      </form>
      {failure === null ? null : (
        <p role="alert" className="text-sm text-danger">
          {failure}
        </p>
      )}
    </>
  );
}

function RuleList({ rules }: { rules: readonly AlertRuleView[] }): React.ReactElement {
  return (
    <section aria-label="Alert rules" data-testid="alert-rules" className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">Rules ({rules.length})</h2>
      {rules.length === 0 ? (
        <p className="text-sm text-fg-muted">No alert rule exists for this project.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {rules.map((rule) => (
            <li key={rule.id}>
              <UserText className="font-medium">{rule.name}</UserText>
              <span className="text-fg-muted">
                {' '}
                fires {rule.comparator} {rule.threshold} | {rule.enabled ? 'on' : 'off'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EventList({ page }: { page: AlertEventsResponse }): React.ReactElement {
  const { events, truncated } = page;
  return (
    <section aria-label="Alert events" data-testid="alert-events" className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">Transitions ({events.length})</h2>
      {truncated ? (
        <p data-testid="alert-events-truncated" role="status" className="text-sm text-fg-muted">
          Showing the most recent transitions. Older ones are not on this page.
        </p>
      ) : null}
      {events.length === 0 ? (
        <p className="text-sm text-fg-muted">
          No transition yet. A rule fires when the nightly index crosses it.
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {events.map((event) => (
            <li key={event.id}>
              value {event.value.toFixed(1)} | fired {event.firedAt.slice(0, 10)} |{' '}
              {event.resolvedAt === null ? 'open' : `resolved ${event.resolvedAt.slice(0, 10)}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Alerts({
  api,
  projectId,
}: {
  api: AlertsApi;
  projectId: string | undefined;
}): React.ReactElement {
  const [version, setVersion] = React.useState(0);
  const rules = useResource(
    () => (projectId === undefined ? Promise.resolve([]) : api.rules(projectId)),
    [api, projectId, version],
  );
  const events = useResource(
    () =>
      projectId === undefined
        ? Promise.resolve({ events: [], truncated: false } satisfies AlertEventsResponse)
        : api.events(projectId),
    [api, projectId, version],
  );
  if (rules.status === 'loading' || events.status === 'loading') {
    return (
      <PageShell title="Alerts" testId="alerts-page">
        <Skeleton data-testid="alerts-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (rules.status === 'error') {
    return (
      <PageShell title="Alerts" testId="alerts-page">
        <Unread message={rules.message} />
      </PageShell>
    );
  }
  if (events.status === 'error') {
    return (
      <PageShell title="Alerts" testId="alerts-page">
        <Unread message={events.message} />
      </PageShell>
    );
  }
  if (projectId === undefined) {
    return (
      <PageShell title="Alerts" testId="alerts-page">
        <p data-testid="alerts-empty" role="status" className="text-sm text-fg-muted">
          No project is selected, so the alerts could not be read. Choose one to see its rules.
        </p>
      </PageShell>
    );
  }
  return (
    <PageShell title="Alerts" testId="alerts-page">
      <AlertRuleForm
        projectId={projectId}
        create={api.create}
        onAdded={() => setVersion((current) => current + 1)}
      />
      <RuleList rules={rules.value} />
      <EventList page={events.value} />
    </PageShell>
  );
}
