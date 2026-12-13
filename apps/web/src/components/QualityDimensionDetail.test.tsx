import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { QualityIndex } from '@lupin/shared-contracts';
import { QualityDimensionDetail } from './QualityDimensionDetail.js';

const INDEX: QualityIndex = {
  window: '7d',
  composite: 55,
  confidence: 0.6,
  delta: null,
  dimensions: [
    {
      dimension: 'security',
      label: 'Security',
      weight: 15,
      score: 40,
      confidence: 0.6,
      status: 'partial',
      delta: -2.5,
      readings: [
        {
          key: 'security.openCritical',
          label: 'Open critical findings',
          value: 2,
          unit: 'count',
          score: 20,
          weight: 3,
          direction: 'lower-is-better',
          source: 'findings ledger',
          window: '7d',
        },
        {
          key: 'security.mttrHours',
          label: 'Security MTTR',
          value: null,
          unit: 'seconds',
          score: null,
          weight: 2,
          direction: 'lower-is-better',
          source: 'findings ledger',
          window: '7d',
        },
      ],
    },
    {
      dimension: 'stability',
      label: 'Stability',
      weight: 25,
      score: 90,
      confidence: 1,
      status: 'measured',
      delta: 1,
      readings: [],
    },
    {
      dimension: 'speed',
      label: 'Speed',
      weight: 15,
      score: null,
      confidence: 0,
      status: 'unknown',
      delta: null,
      readings: [],
    },
    {
      dimension: 'confidence',
      label: 'Confidence',
      weight: 20,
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
  suggestedAction: null,
  unavailable: ['speed', 'confidence', 'cleanliness', 'delivery'],
};

const load = (value: QualityIndex | null) => async () => value;

describe('the quality dimension page', () => {
  it('lists every reading with its value, source and window', async () => {
    render(<QualityDimensionDetail dimension="security" projectId="p-1" load={load(INDEX)} />);
    expect(await screen.findByTestId('quality-dimension-page')).toBeTruthy();
    expect(screen.getByText('Security')).toBeTruthy();
    expect(screen.getByTestId('quality-dimension-score').textContent).toBe('40.0 / 100');
    const readings = screen.getByTestId('quality-readings').textContent ?? '';
    expect(readings).toContain('Open critical findings');
    expect(readings).toContain('2');
    expect(readings).toContain('findings ledger');
    expect(readings).toContain('not measured');
  });

  it('refuses a dimension that is not one of the six', async () => {
    render(
      <QualityDimensionDetail dimension={'nonsense' as never} projectId="p-1" load={load(INDEX)} />,
    );
    expect((await screen.findByTestId('quality-dimension-unknown')).textContent).toContain(
      'nonsense',
    );
  });

  it('shows an unmeasured dimension as unknown, never as zero', async () => {
    render(<QualityDimensionDetail dimension="speed" projectId="p-1" load={load(INDEX)} />);
    expect((await screen.findByTestId('quality-dimension-score')).textContent).toBe('unknown');
    expect(screen.getByText(/no previous window/u)).toBeTruthy();
  });

  it('shows a measured dimension’s delta and a negative driver’s sign', async () => {
    const withDelta: QualityIndex = {
      ...INDEX,
      dimensions: INDEX.dimensions.map((dimension) =>
        dimension.dimension === 'security' ? { ...dimension, score: 71, delta: -2.5 } : dimension,
      ),
    };
    render(<QualityDimensionDetail dimension="security" projectId="p-1" load={load(withDelta)} />);
    expect((await screen.findByTestId('quality-dimension-score')).textContent).toBe('71.0 / 100');
    expect(screen.getByText(/-2.5 this window/u)).toBeTruthy();
    expect(screen.getByText(/-1.9 points/u)).toBeTruthy();
  });

  it('draws its loading state inside the page frame', () => {
    render(
      <QualityDimensionDetail
        dimension="stability"
        projectId="p-1"
        load={() => new Promise(() => undefined)}
      />,
    );
    expect(screen.getByTestId('quality-dimension-loading')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Quality dimension' })).toBeTruthy();
  });

  it('asks for a project when the window has none', async () => {
    render(
      <QualityDimensionDetail dimension="stability" projectId={undefined} load={load(null)} />,
    );
    expect((await screen.findByTestId('quality-dimension-empty')).textContent).toContain(
      'Choose a project',
    );
  });

  it('says it could not read the dimension rather than drawing zeros', async () => {
    render(
      <QualityDimensionDetail
        dimension="security"
        projectId="p-1"
        load={async () => {
          throw new Error('the API is down');
        }}
      />,
    );
    expect((await screen.findByTestId('quality-dimension-unread')).textContent).toContain(
      'the API is down',
    );
  });
});
