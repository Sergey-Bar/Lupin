import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LocalOnlyNotice } from './LocalOnlyNotice.js';

describe('LocalOnlyNotice', () => {
  it('titles the page like every other, says why it is off, and offers the way home', () => {
    render(<LocalOnlyNotice pathname="/dashboard/settings/members" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Members' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Off on this install');
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute(
      'href',
      '/dashboard/now',
    );
  });
});
