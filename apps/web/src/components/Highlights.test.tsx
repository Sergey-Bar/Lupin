import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CircleCheck } from '@lupin/ui';
import { changeSentence, Highlights, type Highlight } from './Highlights.js';
import type { Comparison } from '../lib/insights.js';

const PASS: Highlight = {
  id: 'pass-rate',
  title: 'Pass rate',
  Icon: CircleCheck,
  tone: 'text-chart-pass',
  href: '/dashboard/analytics',
  value: '92.5',
  unit: '%',
  sentence: 'Up 4% from the previous 14 days.',
  chart: { kind: 'line', points: [80, 90, 92.5], label: 'Pass rate by day' },
};

function comparison(delta: number | null): Comparison {
  return {
    key: 'passRate',
    label: 'Pass rate',
    before: 80,
    now: delta === null ? null : 80 + delta,
    delta,
    verdict: delta === null ? 'unknown' : 'better',
    format: (value) => `${value.toFixed(1)}%`,
  };
}

describe('Highlights', () => {
  it('draws each figure as a card: its name, the number, a small chart and one sentence', () => {
    render(<Highlights items={[PASS]} />);
    const section = screen.getByRole('region', { name: 'Highlights' });
    const card = within(section).getByRole('link', { name: /Pass rate/u });
    expect(card).toHaveAttribute('href', '/dashboard/analytics');
    expect(within(card).getByText('92.5')).toBeInTheDocument();
    expect(within(card).getByText('%')).toBeInTheDocument();
    expect(within(card).getByRole('img', { name: /Pass rate by day/u })).toBeInTheDocument();
    expect(within(card).getByText('Up 4% from the previous 14 days.')).toBeInTheDocument();
  });

  it('draws bars from the real series and a ring for a score out of 100', () => {
    render(
      <Highlights
        items={[
          {
            ...PASS,
            id: 'runs',
            title: 'Runs',
            chart: { kind: 'bars', points: [0, 2, 5], label: 'Runs by day' },
          },
          {
            ...PASS,
            id: 'score',
            title: 'Health score',
            chart: { kind: 'ring', value: 64, label: 'Health score' },
          },
        ]}
      />,
    );
    const bars = screen.getByRole('img', { name: 'Runs by day' });
    expect(bars.querySelectorAll('rect')).toHaveLength(3);
    const ring = screen.getByRole('img', { name: 'Health score, 64 of 100' });
    expect(ring.querySelector('[data-arc]')).toHaveAttribute('stroke-dasharray', '64 100');
  });

  it('draws a score of zero as the empty track, with no stray dot', () => {
    render(
      <Highlights
        items={[{ ...PASS, chart: { kind: 'ring', value: 0, label: 'Health score' } }]}
      />,
    );
    const ring = screen.getByRole('img', { name: 'Health score, 0 of 100' });
    expect(ring.querySelector('[data-arc]')).toBeNull();
  });

  it('says there is nothing to show instead of drawing a chart over no data', () => {
    render(
      <Highlights
        items={[
          {
            ...PASS,
            value: null,
            unit: undefined,
            chart: undefined,
            sentence: 'No runs in the last 14 days.',
          },
        ]}
      />,
    );
    const card = screen.getByRole('link', { name: /Pass rate/u });
    expect(within(card).queryByRole('img')).toBeNull();
    expect(within(card).getByText('No runs in the last 14 days.')).toBeInTheDocument();
    expect(within(card).getByText('—')).toBeInTheDocument();
  });
});

describe('changeSentence', () => {
  it('says the change against the previous window in plain words', () => {
    expect(changeSentence(comparison(4), 14)).toBe('Up 4.0% from the previous 14 days.');
    expect(changeSentence(comparison(-2.5), 7)).toBe('Down 2.5% from the previous 7 days.');
    expect(changeSentence(comparison(0), 30)).toBe('Same as the previous 30 days.');
    expect(changeSentence(comparison(null), 14)).toBe('No earlier window to compare.');
    expect(changeSentence(undefined, 14)).toBe('No earlier window to compare.');
  });
});
