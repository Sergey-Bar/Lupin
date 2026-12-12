import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReportPreview } from './ReportPreview.js';

const TEXT = [
  '🔴 Weekly quality report',
  '66.7% passed across 3 runs.',
  '🔴 run 07b8681d failed',
  'Top actions:',
  '1. checkout: Rotate the leaked token (+12.0 pts)',
  '• Not measured yet: DORA, AI code',
  'http://localhost:5173/dashboard/now',
].join('\n');

describe('ReportPreview', () => {
  it('draws the report as a message card: a title with its mark, not a block of raw text', () => {
    const { container } = render(<ReportPreview preview={{ status: 'bad', text: TEXT }} />);
    const card = screen.getByTestId('report-preview');
    expect(card.tagName).not.toBe('PRE');
    expect(within(card).getByRole('heading', { name: 'Weekly quality report' })).toBeVisible();
    // The emoji are the chat platforms' status marks; on screen the product's own mark says it.
    expect(card.textContent).not.toMatch(/[🔴🟡🟢•]/u);
    expect(container.querySelector('.bg-danger')).not.toBeNull();
  });

  it('keeps every line of the message, and opens the link as a link', () => {
    render(<ReportPreview preview={{ status: 'bad', text: TEXT }} />);
    const card = screen.getByTestId('report-preview');
    expect(card).toHaveTextContent('66.7% passed across 3 runs.');
    expect(card).toHaveTextContent('run 07b8681d failed');
    expect(card).toHaveTextContent('checkout: Rotate the leaked token (+12.0 pts)');
    expect(card).toHaveTextContent('Not measured yet: DORA, AI code');
    expect(within(card).getByRole('link', { name: 'Open in Lupin' })).toHaveAttribute(
      'href',
      'http://localhost:5173/dashboard/now',
    );
  });
});
