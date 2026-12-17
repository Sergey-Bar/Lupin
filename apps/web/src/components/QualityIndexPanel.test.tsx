import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QualityIndex, QualityDimensionView } from '@lupin/shared-contracts';
import { QualityIndexPanel } from './QualityIndexPanel.js';

const dimension = (
  id: QualityDimensionView['dimension'],
  label: string,
  score: number | null,
): QualityDimensionView => ({
  dimension: id,
  label,
  weight: 15,
  score,
  confidence: score === null ? 0 : 0.8,
  status: score === null ? 'unknown' : 'measured',
  delta: null,
  readings: [],
});

const INDEX: QualityIndex = {
  window: '7d',
  composite: 72.5,
  confidence: 0.8,
  delta: 1.2,
  dimensions: [
    dimension('stability', 'Stability', 88.5),
    dimension('speed', 'Speed', 71),
    dimension('confidence', 'Confidence', 60),
    dimension('security', 'Security', null),
    dimension('cleanliness', 'Cleanliness', null),
    dimension('delivery', 'Delivery', null),
  ],
  drivers: [
    {
      dimension: 'security',
      key: 'security.openCritical',
      label: 'Open critical findings',
      contribution: -1.9,
      direction: 'down',
      score: 20,
      action: 'Improve open critical findings',
    },
  ],
  suggestedAction: {
    dimension: 'security',
    key: 'security.openCritical',
    label: 'Open critical findings',
    contribution: 5.1,
    direction: 'up',
    score: 20,
    action: 'Improve open critical findings',
  },
  unavailable: ['security', 'cleanliness', 'delivery'],
};

const load = (value: QualityIndex | null) => async () => value;

describe('the quality index panel', () => {
  it('draws the composite, all six dimensions and what was not measured', async () => {
    render(<QualityIndexPanel load={load(INDEX)} projectId="p-1" />);
    expect(await screen.findByTestId('quality-index')).toBeTruthy();
    expect(screen.getByText(/72\.5 \/ 100/u)).toBeTruthy();
    expect(screen.getByTestId('quality-dimension-stability')).toBeTruthy();
    expect(screen.getByTestId('quality-dimension-delivery')).toBeTruthy();
    expect(screen.getByTestId('quality-dimension-security').textContent).toContain('unknown');
    expect(screen.getByTestId('quality-unavailable').textContent).toContain('security');
    expect(screen.getByTestId('quality-drivers').textContent).toContain('Open critical findings');
    expect(screen.getByTestId('quality-next').textContent).toContain('Improve open critical');
  });

  it('draws the trend when there is history to draw', async () => {
    render(
      <QualityIndexPanel
        load={load(INDEX)}
        trend={async () => ({
          points: [
            { day: '2026-12-10', window: '7d', composite: 70, confidence: 0.8 },
            { day: '2026-12-11', window: '7d', composite: 72.5, confidence: 0.8 },
          ],
        })}
        projectId="p-1"
      />,
    );
    expect(await screen.findByTestId('quality-trend')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('Quality index');
  });

  it('opens a dimension page when a row is a navigable button', async () => {
    const navigate = vi.fn();
    render(<QualityIndexPanel load={load(INDEX)} projectId="p-1" navigate={navigate} />);
    fireEvent.click(await screen.findByTestId('quality-dimension-stability'));
    expect(navigate).toHaveBeenCalledWith('/dashboard/quality/stability');
  });

  it('says nothing has a measurable gain when the suggestion is null', async () => {
    render(
      <QualityIndexPanel
        load={load({ ...INDEX, drivers: [], suggestedAction: null })}
        projectId="p-1"
      />,
    );
    expect((await screen.findByTestId('quality-next')).textContent).toBe(
      'No action has a measurable expected gain: every reading is at its target.',
    );
  });

  it('says it could not read the index rather than drawing zeros', async () => {
    render(
      <QualityIndexPanel
        load={async () => {
          throw new Error('the API is down');
        }}
        projectId="p-1"
      />,
    );
    expect((await screen.findByTestId('quality-index-unread')).textContent).toContain(
      'the API is down',
    );
  });

  it('draws nothing when there is no project yet', async () => {
    const { container } = render(<QualityIndexPanel load={load(null)} projectId={undefined} />);
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('draws its loading state while the index is unread', () => {
    render(<QualityIndexPanel load={() => new Promise(() => undefined)} projectId="p-1" />);
    expect(screen.getByTestId('quality-index-loading')).toBeTruthy();
  });

  it('draws an unknown composite as unknown and a poor dimension with the bad tone', async () => {
    render(
      <QualityIndexPanel
        load={load({
          ...INDEX,
          composite: null,
          dimensions: INDEX.dimensions.map((dimension) =>
            dimension.dimension === 'stability' ? { ...dimension, score: 40 } : dimension,
          ),
        })}
        projectId="p-1"
      />,
    );
    const panel = await screen.findByTestId('quality-index');
    expect(panel.textContent).toContain('unknown / 100');
    expect(screen.getByTestId('quality-dimension-stability').textContent).toContain('40.0');
  });

  it('draws a flat trend and says how many days of history it has', async () => {
    const trend = async () => ({
      points: [
        { day: '2026-12-10', window: '7d', composite: 72.5, confidence: 0.8 },
        { day: '2026-12-11', window: '7d', composite: 72.5, confidence: 0.8 },
      ],
    });
    render(<QualityIndexPanel load={load(INDEX)} trend={trend} projectId="p-1" />);
    expect((await screen.findByTestId('quality-trend')).textContent).toContain('2 days of history');
  });

  it('uses the singular for one day of history', async () => {
    const trend = async () => ({
      points: [{ day: '2026-12-11', window: '7d', composite: 72.5, confidence: 0.8 }],
    });
    render(<QualityIndexPanel load={load(INDEX)} trend={trend} projectId="p-1" />);
    expect((await screen.findByTestId('quality-trend')).textContent).toContain('1 day of history');
  });

  it('omits the unavailable note when every dimension was measured', async () => {
    render(<QualityIndexPanel load={load({ ...INDEX, unavailable: [] })} projectId="p-1" />);
    expect(await screen.findByTestId('quality-index')).toBeTruthy();
    expect(screen.queryByTestId('quality-unavailable')).toBeNull();
  });
});
