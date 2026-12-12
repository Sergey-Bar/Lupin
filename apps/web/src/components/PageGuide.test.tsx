import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render as baseRender, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../theme/ThemeProvider.js';
import userEvent from '@testing-library/user-event';
import { PageGuide } from './PageGuide.js';
import { routeManifest } from '../route-manifest.js';
import { pageGuidance } from '../page-guidance.js';

afterEach(cleanup);

/** The corner carries the appearance switch, which reads the theme. */
const render = (ui: React.ReactElement) => baseRender(ui, { wrapper: ThemeProvider });

describe('contextual page guidance', () => {
  it('covers every registered screen, including parameterized detail pages', () => {
    expect(Object.keys(pageGuidance).sort()).toEqual(routeManifest.map((route) => route.id).sort());
    for (const route of routeManifest) {
      const view = render(<PageGuide pathname={route.path.replace(/:[^/]+/gu, 'example')} />);
      expect(screen.getByText(`How to use ${route.label}`)).toBeTruthy();
      view.unmount();
    }
  });

  it('opens its native disclosure and resets when navigating to another screen', async () => {
    const user = userEvent.setup();
    const view = render(<PageGuide pathname="/dashboard/runs" />);
    const summary = screen.getByText('How to use Runs').closest('summary');
    expect(summary).not.toBeNull();
    if (!summary) throw new Error('Expected a native summary');
    await user.click(summary);
    expect(summary?.parentElement?.hasAttribute('open')).toBe(true);
    expect(screen.getByText(pageGuidance.runs.purpose)).toBeTruthy();
    view.rerender(<PageGuide pathname="/dashboard/quarantine" />);
    expect(screen.getByText('How to use Quarantine').closest('details')?.hasAttribute('open')).toBe(
      false,
    );
  });

  it('describes quarantine as the API does: approved entries are released, rejections are final', () => {
    // `QUARANTINE_TRANSITIONS` in apps/api/src/modules/dashboard/schemas.ts allows
    // approved -> released, and auto-quarantine releases entries after a clean streak.
    const { remember } = pageGuidance.quarantine;
    expect(remember).not.toMatch(/approved[^.]*final/i);
    expect(remember).toMatch(/released/i);
    expect(remember).toMatch(/reject[^.]*final/i);
  });

  it('puts one quiet theme button in the corner: no toggle, a press moves Light, Dark, Auto', () => {
    localStorage.setItem('lupin-theme', 'light');
    render(<PageGuide pathname="/dashboard/runs" />);
    const corner = screen.getByTestId('page-corner');
    expect(within(corner).getByText('How to use Runs')).toBeTruthy();
    // No segmented control: one button, named for what it is now and what a press does.
    expect(within(corner).queryByRole('group', { name: 'Appearance' })).toBeNull();
    const button = within(corner).getByRole('button', { name: /^Theme: Light/u });
    expect(button).not.toHaveAttribute('aria-pressed');
    fireEvent.click(button);
    expect(localStorage.getItem('lupin-theme')).toBe('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    fireEvent.click(within(corner).getByRole('button', { name: /^Theme: Dark/u }));
    expect(localStorage.getItem('lupin-theme')).toBe('system');
    fireEvent.click(within(corner).getByRole('button', { name: /^Theme: Auto/u }));
    expect(localStorage.getItem('lupin-theme')).toBe('light');
  });

  it('does not display unrelated guidance on an unknown path', () => {
    const view = render(<PageGuide pathname="/not-a-page" />);
    expect(view.container.innerHTML).toBe('');
  });
});
