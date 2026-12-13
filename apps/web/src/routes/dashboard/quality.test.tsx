import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QualityIndex, QualityPortfolio } from '@lupin/shared-contracts';
import { MemoryRouter } from '../../router.js';

/**
 * The Quality Index routes, mounted by the real router.
 *
 * The pages and the panel have their own suites; this one proves the routes are registered,
 * read the dimension parameter, and follow a dimension's word to its readings.
 */

const INDEX: QualityIndex = {
  window: '7d',
  composite: 72.5,
  confidence: 0.8,
  delta: null,
  dimensions: [
    {
      dimension: 'stability',
      label: 'Stability',
      weight: 25,
      score: 88.5,
      confidence: 1,
      status: 'measured',
      delta: null,
      readings: [],
    },
    {
      dimension: 'speed',
      label: 'Speed',
      weight: 15,
      score: 71,
      confidence: 1,
      status: 'measured',
      delta: null,
      readings: [],
    },
    {
      dimension: 'confidence',
      label: 'Confidence',
      weight: 20,
      score: 60,
      confidence: 1,
      status: 'measured',
      delta: null,
      readings: [],
    },
    {
      dimension: 'security',
      label: 'Security',
      weight: 15,
      score: null,
      confidence: 0,
      status: 'unknown',
      delta: null,
      readings: [],
    },
    {
      dimension: 'cleanliness',
      label: 'Cleanliness',
      weight: 10,
      score: null,
      confidence: 0,
      status: 'unknown',
      delta: null,
      readings: [],
    },
    {
      dimension: 'delivery',
      label: 'Delivery',
      weight: 15,
      score: null,
      confidence: 0,
      status: 'unknown',
      delta: null,
      readings: [],
    },
  ],
  drivers: [],
  suggestedAction: null,
  unavailable: ['security', 'cleanliness', 'delivery'],
};

const PORTFOLIO: QualityPortfolio = {
  window: '7d',
  projects: [],
  best: null,
  worst: null,
};

function stubFetch(projects: unknown[] = []): string[] {
  const asked: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      const body = url.includes('/api/v1/quality/index?')
        ? JSON.stringify(INDEX)
        : url.includes('/api/v1/quality/portfolio?')
          ? JSON.stringify(PORTFOLIO)
          : url.endsWith('/api/v1/projects')
            ? JSON.stringify({ projects })
            : '[]';
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the quality routes', () => {
  it('opens the index and follows a dimension to its readings', async () => {
    stubFetch();
    window.scrollTo = () => undefined;
    render(<MemoryRouter initialEntries={['/dashboard/quality?project=p-1']} />);

    expect(await screen.findByTestId('quality-index', {}, { timeout: 15_000 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Quality index' })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('quality-dimension-stability'));

    expect(
      await screen.findByTestId('quality-dimension-page', {}, { timeout: 15_000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Stability' })).toBeInTheDocument();
  });

  it('uses the first project when the address names none', async () => {
    localStorage.clear();
    const asked = stubFetch([
      {
        id: 'p-1',
        workspaceId: 'w',
        name: 'Project',
        slug: 'p-1',
        repoPath: null,
        detectorVersion: 1,
        createdAt: '2026-10-01T00:00:00.000Z',
      },
    ]);
    window.scrollTo = () => undefined;
    render(<MemoryRouter initialEntries={['/dashboard/quality']} />);

    expect(await screen.findByTestId('quality-index', {}, { timeout: 15_000 })).toBeInTheDocument();
    expect(asked).toContain('/api/v1/projects');
    expect(asked.some((url) => url.includes('/api/v1/quality/index?projectId=p-1'))).toBe(true);
  });

  it('draws the page for an install with no project yet', async () => {
    localStorage.clear();
    stubFetch();
    window.scrollTo = () => undefined;
    render(<MemoryRouter initialEntries={['/dashboard/quality']} />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Quality index' }, { timeout: 15_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('quality-index')).toBeNull();
  });

  it('draws its own state for a dimension the index does not name', async () => {
    stubFetch();
    window.scrollTo = () => undefined;
    render(<MemoryRouter initialEntries={['/dashboard/quality/nonsense?project=p-1']} />);

    expect(
      await screen.findByText(
        /is not one of the six Quality Index dimensions/u,
        {},
        {
          timeout: 15_000,
        },
      ),
    ).toBeInTheDocument();
  });
});
