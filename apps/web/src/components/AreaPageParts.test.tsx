import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AreaHeader, AreaNotices, AreaVerdict, verdictLine } from './AreaPageParts.js';

describe('AreaPage parts', () => {
  it('says one thing or several when the verdict repeats the first title', () => {
    const first = {
      id: 'a',
      title: 'Gateway is red',
      detail: 'x',
      tone: 'bad' as const,
      action: { label: 'Open', to: '/runs' },
    };
    expect(verdictLine('Gateway is red', first, 1)).toBe('One thing needs you.');
    expect(verdictLine('Gateway is red', first, 3)).toBe('3 things need you.');
    expect(verdictLine('A different verdict', first, 3)).toBe('A different verdict');
  });

  it('renders the passed header options, a failure notice and a hero-or-verdict choice', () => {
    const { rerender } = render(
      <AreaHeader title="Runs" actions={<button type="button">Open</button>} subtitle="today" />,
    );
    expect(screen.getByRole('heading', { name: 'Runs' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
    expect(screen.getByText('today')).toBeInTheDocument();
    rerender(<AreaNotices actionFailure="Could not refresh" notice="Saved" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not refresh');
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    rerender(<AreaVerdict hero={<div>hero</div>} verdict="r" first={undefined} needing={0} />);
    expect(screen.queryByTestId('area-verdict')).toBeNull();
    rerender(<AreaVerdict verdict="r" first={undefined} needing={0} />);
    expect(screen.getByTestId('area-verdict')).toHaveTextContent('r');
  });
});
