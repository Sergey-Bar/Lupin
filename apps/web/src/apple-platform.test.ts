import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Apple's Human Interface Guidelines, the parts a web app can honour, held as facts about the
 * files that carry them. Each one is a thing an iPhone does wrong without it.
 */
const html = readFileSync(path.join(import.meta.dirname, '..', 'index.html'), 'utf8');
const css = readFileSync(path.join(import.meta.dirname, 'index.css'), 'utf8');
const navBar = readFileSync(path.join(import.meta.dirname, 'components', 'NavBar.tsx'), 'utf8');

/** The body of the first `@media (pointer: coarse)` block. */
function coarseBlock(): string {
  const start = css.indexOf('@media (pointer: coarse) {');
  if (start === -1) return '';
  let depth = 0;
  for (let index = css.indexOf('{', start); index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    if (css[index] === '}') depth -= 1;
    if (depth === 0) return css.slice(start, index);
  }
  return '';
}

/** Width and height from a PNG's IHDR chunk, so a resized file cannot pass as the right size. */
function pngSize(file: string): [number, number] {
  const bytes = readFileSync(path.join(import.meta.dirname, '..', 'public', file));
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

describe('Apple platform conventions', () => {
  it('has a home screen icon for iPhone and a manifest for Android, at the sizes each asks for', () => {
    expect(html).toMatch(/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" \/>/u);
    expect(html).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest" \/>/u);
    expect(pngSize('apple-touch-icon.png')).toEqual([180, 180]);
    const manifest = JSON.parse(
      readFileSync(path.join(import.meta.dirname, '..', 'public', 'manifest.webmanifest'), 'utf8'),
    ) as {
      name: string;
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string }>;
    };
    expect(manifest).toMatchObject({
      name: 'Lupin',
      display: 'standalone',
      start_url: '/dashboard/now',
    });
    for (const icon of manifest.icons) {
      const [width, height] = pngSize(icon.src.replace(/^\//u, ''));
      expect(`${String(width)}x${String(height)}`).toBe(icon.sizes);
    }
    expect(manifest.icons.map((icon) => icon.sizes).sort()).toEqual(['192x192', '512x512']);
  });

  it('draws under the notch and the home indicator, so the safe-area insets are real', () => {
    // Without `viewport-fit=cover`, every `env(safe-area-inset-*)` is 0 on an iPhone.
    expect(html).toMatch(/name="viewport"[^>]*viewport-fit=cover/u);
    expect(navBar).toContain('pt-[env(safe-area-inset-top)]');
    expect(navBar).toContain('pb-[env(safe-area-inset-bottom)]');
    expect(css).toMatch(
      /padding-inline:\s*env\(safe-area-inset-left\)\s+env\(safe-area-inset-right\)/u,
    );
  });

  it('names itself on the home screen and declares both colour schemes', () => {
    expect(html).toMatch(/name="apple-mobile-web-app-title"\s+content="Lupin"/u);
    expect(html).toMatch(/name="color-scheme"\s+content="light dark"/u);
  });

  it('gives every control on a touch screen at least 44 by 44 points', () => {
    const coarse = coarseBlock();
    expect(coarse, 'no touch-screen rule').not.toBe('');
    expect(coarse).toMatch(/button[\s\S]*min-height:\s*44px/u);
    expect(coarse).toMatch(/min-width:\s*44px/u);
  });

  it('keeps form text at 16px on a touch screen, so Safari does not zoom in on focus', () => {
    expect(coarseBlock()).toMatch(/input[\s\S]*font-size:\s*max\(16px,\s*1em\)/u);
  });

  it('has no grey tap flash and no landscape text inflation: the press state is the feedback', () => {
    expect(css).toMatch(/-webkit-tap-highlight-color:\s*transparent/u);
    expect(css).toMatch(/-webkit-text-size-adjust:\s*100%/u);
    expect(css).toMatch(/[^-]text-size-adjust:\s*100%/u);
  });
});
