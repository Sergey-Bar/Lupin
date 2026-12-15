import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ApiQuality } from '@lupin/shared-contracts';
import { ApiQualityView } from './ApiQualityView.js';

const QUALITY: ApiQuality = {
  window: '7d',
  collections: [
    {
      recipe: 'newman',
      runs: 2,
      tests: 4,
      passed: 3,
      failed: 1,
      passRate: 0.75,
      p95Ms: 120,
      lastRunAt: '2026-12-12T00:00:00.000Z',
    },
    {
      recipe: 'pact',
      runs: 1,
      tests: 1,
      passed: 1,
      failed: 0,
      passRate: 1,
      p95Ms: null,
      lastRunAt: null,
    },
  ],
};

const load = (value: ApiQuality | null) => async () => value;

describe('the API quality view', () => {
  it('shows assertion pass rate, p95 and the last run per collection', async () => {
    render(<ApiQualityView source={load(QUALITY)} projectId="p-1" />);
    expect(await screen.findByTestId('api-quality-page')).toBeTruthy();
    const newman = screen.getByTestId('api-quality-row-newman').textContent ?? '';
    expect(newman).toContain('75%');
    expect(newman).toContain('3/4');
    expect(newman).toContain('120 ms');
    expect(newman).toContain('2026-12-12');
    expect(screen.getByTestId('api-quality-row-pact').textContent).toContain('unknown');
  });

  it('says the window had no collection rather than drawing an empty table', async () => {
    render(<ApiQualityView source={load({ window: '7d', collections: [] })} projectId="p-1" />);
    expect(await screen.findByText(/No API collection recipe ran/u)).toBeInTheDocument();
  });

  it('asks for a project when the read returns nothing', async () => {
    render(<ApiQualityView source={load(null)} projectId={undefined} />);
    expect(await screen.findByTestId('api-quality-empty')).toBeInTheDocument();
  });

  it('says it could not read API quality rather than drawing zeros', async () => {
    render(
      <ApiQualityView
        source={async () => {
          throw new Error('the API is down');
        }}
        projectId="p-1"
      />,
    );
    expect((await screen.findByTestId('api-quality-unread')).textContent).toContain(
      'the API is down',
    );
  });
});
