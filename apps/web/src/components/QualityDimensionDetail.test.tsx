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
