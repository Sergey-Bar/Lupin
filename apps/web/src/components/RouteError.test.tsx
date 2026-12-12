import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RouteError } from './RouteError.js';

describe('RouteError', () => {
  it('says a page failed in plain words, with one way out, never a raw red stack', () => {
    const reload = vi.fn();
    render(
      <RouteError
        error={new Error('Failed to fetch dynamically imported module')}
        reload={reload}
      />,
    );
    expect(screen.getByRole('heading', { name: 'This page could not open' })).toBeInTheDocument();
    // A failed chunk is a new version on the server: reloading is the fix, so it is the button.
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.queryByText('Something went wrong!')).toBeNull();
  });
});
