import { Monitor, Moon, Sun } from '@lupin/ui';
import { useTheme, type Theme } from '../theme/ThemeProvider.js';

const CHOICES = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'Auto', Icon: Monitor },
] as const satisfies ReadonlyArray<{ value: Theme; label: string; Icon: unknown }>;

/**
 * The theme, as one quiet button in the page corner beside search and the guide: its icon is
 * the theme now, and a press moves to the next one, Light, Dark, Auto. Auto follows the
 * operating system. Settings › Appearance has the same choice laid out in full.
 */
export function ThemeSwitch(): React.ReactElement {
  const { theme, setTheme } = useTheme();
  const index = Math.max(
    0,
    CHOICES.findIndex((choice) => choice.value === theme),
  );
  const { label, Icon } = CHOICES[index] ?? CHOICES[0];
  const next = CHOICES[(index + 1) % CHOICES.length] ?? CHOICES[0];
  return (
    <button
      type="button"
      aria-label={`Theme: ${label}. Press for ${next.label}`}
      title={`Theme: ${label}`}
      onClick={() => setTheme(next.value)}
      className="flex h-10 w-10 items-center justify-center rounded-full text-fg-muted transition-colors duration-100 hover:bg-fg/8 hover:text-fg motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}
