import { Monitor, Moon, Sun, cn } from '@lupin/ui';
import type { Theme } from '../theme/ThemeProvider.js';

const choices = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'Auto', Icon: Monitor },
] as const;

/** Small material previews make the theme choice visible before it is applied. */
export function ThemePicker({
  value,
  onChange,
}: {
  value: Theme;
  onChange: (theme: Theme) => void;
}) {
  return (
    <div role="group" aria-label="Theme" className="flex gap-3">
      {choices.map(({ value: choice, label, Icon }) => (
        <button
          key={choice}
          type="button"
          aria-pressed={value === choice}
          onClick={() => onChange(choice)}
          className={cn(
            // The iOS appearance picker: a preview, its name, and the chosen one ringed in accent.
            'flex min-h-11 w-16 flex-col items-center gap-1.5 rounded-xl text-xs font-medium transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus',
            value === choice ? 'text-fg' : 'text-fg-muted hover:text-fg',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'flex h-10 w-full items-center justify-center overflow-hidden rounded-lg ring-1 ring-fg/15',
              value === choice && 'ring-2 ring-accent',
              choice === 'dark'
                ? 'bg-black text-white'
                : choice === 'light'
                  ? 'bg-white text-black'
                  : 'bg-surface-sunken text-fg',
            )}
          >
            <Icon size={16} />
          </span>
          {label}
        </button>
      ))}
    </div>
  );
}
