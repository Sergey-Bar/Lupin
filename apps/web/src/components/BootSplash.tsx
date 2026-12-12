import React from 'react';
import { Wordmark } from '@lupin/ui';

/** Set once the opening screen has played, so it plays once per browser session. */
export const BOOT_SEEN_KEY = 'lupin-boot-seen';

function shouldPlay(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.documentElement.dataset['motion'] === 'reduced') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true) return false;
  try {
    if (sessionStorage.getItem(BOOT_SEEN_KEY) !== null) return false;
    sessionStorage.setItem(BOOT_SEEN_KEY, '1');
  } catch {
    // Storage refused (a private window): play every load rather than never.
  }
  return true;
}

/**
 * The opening screen, like a phone starting up: the mark opens on a plain page, holds for a
 * moment and the screen fades away onto the app, which has been loading underneath the whole
 * time. Once per session, never for a reader who asked for less motion, and it never takes a
 * click: the page under it is live from the first frame.
 */
export function BootSplash(): React.ReactElement | null {
  const [playing, setPlaying] = React.useState(shouldPlay);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const splash = ref.current;
    if (splash === null) return;
    // A native listener: React's `onAnimationEnd` is resolved through vendor prefixes, and the
    // fade of the screen itself, not the mark inside it, is what ends the opening.
    const done = (event: Event) => {
      if (event.target === splash) setPlaying(false);
    };
    splash.addEventListener('animationend', done);
    return () => splash.removeEventListener('animationend', done);
  }, [playing]);
  if (!playing) return null;
  return (
    <div
      ref={ref}
      data-testid="boot-splash"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-toast flex items-center justify-center bg-surface animate-boot-out"
    >
      <span data-testid="boot-splash-mark" className="animate-boot-mark">
        <Wordmark size="lg" className="text-5xl sm:text-6xl" />
      </span>
    </div>
  );
}
