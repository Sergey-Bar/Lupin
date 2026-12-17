import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SmartTaggedTests } from '@lupin/shared-contracts';
import { TestsHealth } from './TestsHealth.js';

const RULES: SmartTaggedTests['rules'] = {
  flaky: { enabled: true, thresholds: { minFlips: 1 } },
  'new-failure': { enabled: true, thresholds: {} },
  'always-failing': { enabled: true, thresholds: { minRuns: 3 } },
  slow: { enabled: true, thresholds: { minSeconds: 300 } },
  'performance-anomaly': { enabled: false, thresholds: { multiple: 2, minRuns: 3 } },
};

const TAGGED: SmartTaggedTests = {
  window: '7d',
  tests: [
    {
      testId: 'checkout',
      title: 'Checkout',
      tags: [
        {
          tag: 'flaky',
          reason: '2 outcome flips in the window',
          since: '2026-12-04T00:00:00.000Z',
        },
        {
          tag: 'slow',
          reason: '600s is at or above the 300s ceiling',
          since: '2026-12-06T00:00:00.000Z',
        },
      ],
    },
    {
      testId: 'search',
      title: 'Search',
      tags: [
        {
          tag: 'new-failure',
          reason: 'the baseline window carries no failure for this test',
          since: '2026-12-03T00:00:00.000Z',
        },
        {
          tag: 'always-failing',
          reason: 'failed in all 3 runs in the window',
          since: '2026-12-03T00:00:00.000Z',
        },
      ],
    },
  ],
  rules: RULES,
};

const load = (value: SmartTaggedTests | null) => async () => value;

describe('the Tests Health screen', () => {
  it('counts every tag and shows each reason and the date it began', async () => {
    render(<TestsHealth source={load(TAGGED)} projectId="p-1" />);
    // The page test id is on the loading shell too, so awaiting it and then reading the
    // counts raced the fetch: CI rendered the shell, the assertion ran, and the data had
    // not arrived. Await a count instead — it exists only in the loaded tree.
    expect((await screen.findByTestId('tests-health-count-flaky')).textContent).toContain('1');
    expect(screen.getByTestId('tests-health-count-slow').textContent).toContain('1');
    expect(screen.getByTestId('tests-health-count-new-failure').textContent).toContain('1');
    expect(screen.getByTestId('tests-health-count-always-failing').textContent).toContain('1');
    expect(screen.getByTestId('tests-health-count-performance-anomaly').textContent).toContain('0');

    const checkout = screen.getByTestId('tests-health-row-checkout');
    expect(checkout.textContent).toContain('Checkout');
    expect(checkout.textContent).toContain('2 outcome flips');
    expect(checkout.textContent).toContain('2026-12-04');
    const search = screen.getByTestId('tests-health-row-search');
    expect(search.textContent).toContain('failed in all 3 runs');
  });

  it('shows the effective rules, including a disabled one', async () => {
    render(<TestsHealth source={load(TAGGED)} projectId="p-1" />);
    const rules = await screen.findByTestId('tests-health-rules');
    expect(rules.textContent).toContain('Flaky: on | minFlips 1');
    expect(rules.textContent).toContain('Performance anomaly: off');
  });

  it('says the window has no tagged test rather than drawing an empty table', async () => {
    render(<TestsHealth source={load({ ...TAGGED, tests: [] })} projectId="p-1" />);
    expect((await screen.findByTestId('tests-health-none')).textContent).toContain('7d');
  });

  it('says it could not read the tags rather than drawing zeros', async () => {
    render(
      <TestsHealth
        source={async () => {
          throw new Error('the API is down');
        }}
        projectId="p-1"
      />,
    );
    expect((await screen.findByTestId('tests-health-unread')).textContent).toContain(
      'the API is down',
    );
  });
});

describe('test health without a project', () => {
  it('asks for a project instead of drawing an empty tag table', async () => {
    render(<TestsHealth source={async () => null} projectId={undefined} />);
    expect(await screen.findByTestId('tests-health-empty')).toBeInTheDocument();
  });
});
