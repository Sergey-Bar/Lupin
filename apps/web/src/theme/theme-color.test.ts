import { afterEach, describe, expect, it } from 'vitest';
import { syncThemeColor } from './theme-color.js';

describe('syncThemeColor', () => {
  afterEach(() => {
    document.head.querySelector('meta[name="theme-color"]')?.remove();
    document.documentElement.style.removeProperty('--lupin-surface');
    document.documentElement.removeAttribute('data-theme');
  });

  it("paints Safari's bars in the page's own surface, and follows a theme change", async () => {
    document.documentElement.style.setProperty('--lupin-surface', 'rgb(1, 2, 3)');
    const stop = syncThemeColor();
    const meta = document.head.querySelector('meta[name="theme-color"]');
    expect(meta?.getAttribute('content')).toBe('rgb(1, 2, 3)');
    document.documentElement.style.setProperty('--lupin-surface', 'rgb(9, 9, 9)');
    document.documentElement.setAttribute('data-theme', 'dark');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(meta?.getAttribute('content')).toBe('rgb(9, 9, 9)');
    stop();
  });
});
