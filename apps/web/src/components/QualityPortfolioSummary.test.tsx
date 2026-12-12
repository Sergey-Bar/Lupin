import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { QualityDimensionId, QualityPortfolio } from '@lupin/shared-contracts';
import { QualityPortfolioSummary } from './QualityPortfolioSummary.js';

const dimensions = (score: number | null): Record<QualityDimensionId, number | null> => ({
  stability: score,
  speed: score,
  confidence: score,
  security: score,
  cleanliness: score,
  delivery: score,
});

const PORTFOLIO: QualityPortfolio = {
  window: '7d',
  projects: [
    {
      projectId: 'a',
      name: 'Alpha',
      composite: 88,
      confidence: 1,
      dimensions: dimensions(88),
    },
    {
      projectId: 'b',
      name: 'Beta',
      composite: 41,
      confidence: 0.6,
      dimensions: dimensions(41),
    },
    {
      projectId: 'c',
      name: 'Gamma',
      composite: null,
      confidence: 0,
      dimensions: dimensions(null),
    },
  ],
  best: 'a',
  worst: 'b',
};

describe('the quality portfolio summary', () => {
  it('names the best and worst measured project, and lists the unmeasured one as unknown', async () => {
    render(<QualityPortfolioSummary load={async () => PORTFOLIO} />);
    expect(await screen.findByTestId('quality-portfolio')).toBeTruthy();
    expect(screen.getByTestId('quality-portfolio').textContent).toContain(
      'Best: Alpha | Worst: Beta',
    );
    expect(screen.getByText(/Gamma/).textContent).toContain('unknown');
  });

  it('says it could not read the portfolio rather than drawing zeros', async () => {
    render(
      <QualityPortfolioSummary
        load={async () => {
          throw new Error('the API is down');
        }}
      />,
    );
    expect((await screen.findByTestId('quality-portfolio-unread')).textContent).toContain(
      'the API is down',
    );
  });

  it('draws nothing when the workspace has no project', async () => {
    const { container } = render(
      <QualityPortfolioSummary load={async () => ({ ...PORTFOLIO, projects: [] })} />,
    );
    expect(container.textContent).toBe('');
  });
});
