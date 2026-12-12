/** The `srcset` for a product shot, or none when the manifest does not record a `-sm` capture. */
export function shotSrcset(
  shots: ReadonlyArray<{ id: string; sm?: boolean }>,
  id: string,
  theme: 'light' | 'dark',
  base: string,
): string | undefined {
  if (!shots.some((shot) => shot.id === id && shot.sm === true)) return undefined;
  const path = `${base}shots/${id}-${theme}`;
  return `${path}-sm.png 1440w, ${path}.png 2880w`;
}
