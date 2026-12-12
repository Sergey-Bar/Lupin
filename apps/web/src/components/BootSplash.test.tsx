import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOT_SEEN_KEY, BootSplash } from './BootSplash.js';

function stubReducedMotion(reduced: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: reduced,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
}

describe('BootSplash', () => {
  beforeEach(() => {
    sessionStorage.clear();
    delete document.documentElement.dataset['motion'];
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens the first visit of a session on the mark, never in the way of a click', () => {
    stubReducedMotion(false);
    render(<BootSplash />);
    const splash = screen.getByTestId('boot-splash');
    expect(splash).toHaveAttribute('aria-hidden', 'true');
    expect(splash).toHaveClass('pointer-events-none', 'animate-boot-out');
    expect(screen.getByTestId('boot-splash-mark')).toHaveClass('animate-boot-mark');
    expect(sessionStorage.getItem(BOOT_SEEN_KEY)).toBe('1');
  });

  it('removes itself when its fade ends, and not when the mark inside finishes arriving', () => {
    stubReducedMotion(false);
    render(<BootSplash />);
    act(() => {
      fireEvent.animationEnd(screen.getByTestId('boot-splash-mark'));
    });
    expect(screen.getByTestId('boot-splash')).toBeInTheDocument();
    act(() => {
      fireEvent.animationEnd(screen.getByTestId('boot-splash'));
    });
    expect(screen.queryByTestId('boot-splash')).toBeNull();
  });

  it('shows once per session', () => {
    stubReducedMotion(false);
    sessionStorage.setItem(BOOT_SEEN_KEY, '1');
    render(<BootSplash />);
    expect(screen.queryByTestId('boot-splash')).toBeNull();
  });

  it('never shows to a reader who asked for less motion, on the device or in Settings', () => {
    stubReducedMotion(true);
    const first = render(<BootSplash />);
    expect(screen.queryByTestId('boot-splash')).toBeNull();
    first.unmount();
    sessionStorage.clear();
    stubReducedMotion(false);
    document.documentElement.dataset['motion'] = 'reduced';
    render(<BootSplash />);
    expect(screen.queryByTestId('boot-splash')).toBeNull();
  });
});
