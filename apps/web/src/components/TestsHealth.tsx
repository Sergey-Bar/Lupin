import React from 'react';
import { Skeleton } from '@lupin/ui';
import { SMART_TAGS, type SmartTag, type SmartTaggedTests } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import { PageShell } from './PageShell.js';

/**
 * Test Health (QA OS W3): what each test is, why, and since when.
 *
 * The tags are the pure evaluator's output; this page never re-derives one. A tag carries its
 * reason and the moment it began, and both are shown, because a chip with no evidence is a
 * label a person cannot check. The rules section names the effective thresholds so a reader
 * knows what "slow" meant in this workspace.
 */
export type SmartTagsSource = (projectId: string | undefined) => Promise<SmartTaggedTests | null>;

const LABEL: Readonly<Record<SmartTag, string>> = {
  flaky: 'Flaky',
  'new-failure': 'New failure',
  'always-failing': 'Always failing',
  slow: 'Slow',
  'performance-anomaly': 'Performance anomaly',
};

const TONE: Readonly<Record<SmartTag, string>> = {
  flaky: 'border-border text-fg',
  'new-failure': 'border-danger text-danger',
  'always-failing': 'border-danger text-danger',
  slow: 'border-border text-fg-muted',
  'performance-anomaly': 'border-border text-fg-muted',
};

const day = (value: string): string => value.slice(0, 10);

function thresholdsOf(rule: SmartTaggedTests['rules'][SmartTag]): string {
  const entries = Object.entries(rule.thresholds);
  return entries.length === 0
    ? 'no threshold'
    : entries.map(([key, value]) => `${key} ${String(value)}`).join(', ');
}

export function TestsHealth({
  source,
  projectId,
}: {
  source: SmartTagsSource;
  projectId: string | undefined;
}): React.ReactElement {
  const tags = useResource(() => source(projectId), [source, projectId]);
  if (tags.status === 'loading') {
    return (
      <PageShell title="Test health" testId="tests-health-page">
        <Skeleton data-testid="tests-health-loading" className="h-64 w-full" />
      </PageShell>
    );
  }
  if (tags.status === 'error') {
    return (
      <PageShell title="Test health" testId="tests-health-page">
        <p data-testid="tests-health-unread" role="status" className="text-sm text-fg-muted">
          Lupin could not read the smart tags ({tags.message}).
        </p>
      </PageShell>
    );
  }
  const value = tags.value;
  if (value === null) {
    return (
      <PageShell title="Test health" testId="tests-health-page">
        <p data-testid="tests-health-empty" role="status" className="text-sm text-fg-muted">
          No project is selected, so there is no test health to read.
        </p>
      </PageShell>
    );
  }
  const counts = new Map<SmartTag, number>(SMART_TAGS.map((tag) => [tag, 0]));
  for (const test of value.tests) {
    for (const tag of test.tags) counts.set(tag.tag, (counts.get(tag.tag) ?? 0) + 1);
  }
  return (
    <PageShell title="Test health" testId="tests-health-page">
      <ul data-testid="tests-health-counts" className="flex flex-wrap gap-2 text-sm">
        {SMART_TAGS.map((tag) => (
          <li
            key={tag}
            className={`rounded-full border px-2 py-0.5 ${TONE[tag]}`}
            data-testid={`tests-health-count-${tag}`}
          >
            {LABEL[tag]}: {counts.get(tag) ?? 0}
          </li>
        ))}
      </ul>

      {value.tests.length === 0 ? (
        <p data-testid="tests-health-none" className="text-sm text-fg-muted">
          No test carries a smart tag in this window. The window is {value.window}.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-start text-sm">
            <caption className="sr-only">
              Tests with smart tags in the {value.window} window
            </caption>
            <thead className="border-b border-border text-xs text-fg-muted">
              <tr>
                <th scope="col" className="p-2 text-start">
                  Test
                </th>
                <th scope="col" className="p-2 text-start">
                  Tags and why
                </th>
              </tr>
            </thead>
            <tbody>
              {value.tests.map((test) => (
                <tr
                  key={test.testId}
                  data-testid={`tests-health-row-${test.testId}`}
                  className="border-b border-border last:border-b-0"
                >
                  <th scope="row" className="max-w-64 truncate p-2 text-start font-medium">
                    {test.title}
                  </th>
                  <td className="p-2">
                    <ul className="flex flex-col gap-1">
                      {test.tags.map((tag) => (
                        <li key={tag.tag} className="flex flex-wrap items-baseline gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-xs ${TONE[tag.tag]}`}
                          >
                            {LABEL[tag.tag]}
                          </span>
                          <span className="text-fg-muted">
                            {tag.reason} since {day(tag.since)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section aria-label="Effective smart-tag rules" className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold">Rules</h2>
        <ul data-testid="tests-health-rules" className="flex flex-col gap-1 text-xs text-fg-muted">
          {SMART_TAGS.map((tag) => {
            const rule = value.rules[tag];
            return (
              <li key={tag}>
                {LABEL[tag]}: {rule.enabled ? 'on' : 'off'} | {thresholdsOf(rule)}
              </li>
            );
          })}
        </ul>
      </section>
    </PageShell>
  );
}
