import { useEffect, useRef, type RefObject } from 'react';

/** Wheel navigation stays on its control; browser zoom and content scrolling stay native. */
export function useSegmentWheel<T extends string>(
  rowRef: RefObject<HTMLDivElement | null>,
  options: ReadonlyArray<{ value: T }>,
  value: T,
  onChange: (value: T) => void,
) {
  const lastWheel = useRef(0);
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) < 4) return;
      event.preventDefault();
      if (Date.now() - lastWheel.current < 250) return;
      const index = options.findIndex((option) => option.value === value);
      const next = options[index + (event.deltaY > 0 ? 1 : -1)];
      if (next) {
        lastWheel.current = Date.now();
        onChange(next.value);
      }
    };
    row.addEventListener('wheel', wheel, { passive: false });
    return () => row.removeEventListener('wheel', wheel);
  }, [rowRef, options, value, onChange]);
}
