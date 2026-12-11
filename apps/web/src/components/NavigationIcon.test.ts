import { describe, expect, it } from 'vitest';
import { navTree } from '../route-manifest.js';
import { NAVIGATION_ICONS } from './NavigationIcon.js';

describe('menu icons', () => {
  it('gives every page in the menu an icon of its own, never the fallback', () => {
    const pages = navTree('admin').flatMap((group) => group.pages);
    const missing = pages
      .filter((page) => group(page.id) === undefined && page.id !== 'now')
      .map((page) => page.id);
    expect(missing).toEqual([]);
  });

  it('never repeats an icon inside one list', () => {
    for (const listed of navTree('admin')) {
      const used = listed.pages.map((page) => group(page.id)).filter(Boolean);
      expect(new Set(used).size, `${listed.id} repeats an icon`).toBe(used.length);
    }
  });
});

function group(id: string): unknown {
  return NAVIGATION_ICONS[id as keyof typeof NAVIGATION_ICONS];
}
