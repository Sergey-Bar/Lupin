/**
 * Safari tints its bars, and an installed web app its status bar, with `theme-color`. This keeps
 * that colour the page's own surface in every theme, including the reader's explicit choice
 * (a media query in the HTML could only follow the operating system), by reading the token
 * whenever the theme or palette attribute on `<html>` changes. Returns the unsubscribe.
 */
export function syncThemeColor(): () => void {
  const root = document.documentElement;
  let meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta === null) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  const target = meta;
  const paint = () => {
    const surface = getComputedStyle(root).getPropertyValue('--lupin-surface').trim();
    if (surface !== '') target.content = surface;
  };
  paint();
  const observer = new MutationObserver(paint);
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] });
  return () => observer.disconnect();
}
