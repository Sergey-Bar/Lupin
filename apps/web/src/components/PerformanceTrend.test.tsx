import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TestPerformanceResponse } from '@lupin/shared-contracts';
import { PerformanceTrend } from './PerformanceTrend.js';

const TREND: TestPerformanceResponse = {
  window: '7d',
  tests: [
    {
      testId: 'checkout',
      title: 'Checkout',
      samples: 10,
      p50Ms: 120,
      p95Ms: 1000,
      p99Ms: 1200,
      previousP95Ms: 100,
      changeRatio: 10,
      regression: true,
    },
    {
      testId: 'fast',
      title: 'Fast',
      samples: 2,
      p50Ms: 10,
      p95Ms: 12,
      p99Ms: 12,
      previousP95Ms: null,
      changeRatio: null,
      regression: false,
    },
  ],
};

const load = (value: TestPerformanceResponse | null) => async () => value;

describe('the performance trend', () => {
  it('shows the page title while the trend is still loading', () => {
    render(
      <PerformanceTrend
        source={() => new Promise<TestPerformanceResponse | null>(() => {})}
        projectId="p-1"
      />,
    );
    expect(screen.getByRole('heading', { name: 'Test performance' })).toBeInTheDocument();
    expect(screen.getByTestId('performance-trend-loading')).toBeInTheDocument();
  });

  it('shows the percentiles, the previous p95 and the regression chip', async () => {
    render(<PerformanceTrend source={load(TREND)} projectId="p-1" />);
    expect(await screen.findByTestId('performance-trend-page')).toBeTruthy();
    const checkout = screen.getByTestId('performance-row-checkout').textContent ?? '';
    expect(checkout).toContain('Checkout');
    expect(checkout).toContain('1000');
    expect(checkout).toContain('100');
    expect(checkout).toContain('10.00x');
    expect(screen.getByTestId('performance-regression-checkout')).toBeInTheDocument();
    expect(screen.getByTestId('performance-row-fast').textContent).toContain('needs more samples');
  });

  it('says the window has no duration rather than drawing an empty table', async () => {
    render(<PerformanceTrend source={load({ window: '7d', tests: [] })} projectId="p-1" />);
    expect(await screen.findByText(/No test carried a duration/u)).toBeInTheDocument();
  });

  it('says it could not read the trend rather than drawing zeros', async () => {
    render(
      <PerformanceTrend
        source={async () => {
          throw new Error('the API is down');
        }}
        projectId="p-1"
      />,
    );
    expect((await screen.findByTestId('performance-trend-unread')).textContent).toContain(
      'the API is down',
    );
  });

  it('asks for a project when the read returns nothing', async () => {
    render(<PerformanceTrend source={load(null)} projectId={undefined} />);
    expect(await screen.findByTestId('performance-trend-empty')).toBeInTheDocument();
  });
});
