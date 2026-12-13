/**
 * Each `[data-reveal]` section under `root` gets `data-revealed` the first time it scrolls into
 * view, and is then left alone. Sections are hidden by CSS only while `html.js-reveal` is set,
 * and this sets it, so the page is never blank without script or before hydration. Under reduced
 * motion nothing is hidden: everything is marked revealed and no observer is made.
 */
export function revealOnce(root: HTMLElement): () => void {
  const sections = [...root.querySelectorAll<HTMLElement>('[data-reveal]')];
  if (
    typeof IntersectionObserver === 'undefined' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    for (const section of sections) section.dataset.revealed = '';
    return () => {};
  }
  // Hidden at mount, not at first paint: the server-rendered page shows in full, then hides below the fold.
  const html = document.documentElement;
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      (entry.target as HTMLElement).dataset.revealed = '';
      observer.unobserve(entry.target);
    }
  });
  // Already on screen (a reload mid-page) or about to be (a `#section` deep link, scrolled to after
  // mount): shown, never hidden and re-revealed.
  const linked = decodeURIComponent(window.location.hash.slice(1));
  for (const section of sections) {
    const { top, bottom } = section.getBoundingClientRect();
    if ((top < window.innerHeight && bottom > 0) || (linked !== '' && section.id === linked)) {
      section.dataset.revealed = 'static'; // no entrance: it is already showing
    }
  }
  html.classList.add('js-reveal');
  for (const section of sections) {
    if (section.dataset.revealed === undefined) observer.observe(section);
  }
  return () => {
    observer.disconnect();
    html.classList.remove('js-reveal');
  };
}
