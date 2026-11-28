import { Check, Monitor, Moon, Sun, cn } from '@lupin/ui';
import type { Theme } from '../theme/ThemeProvider.js';

const choices = [
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'system', label: 'System', Icon: Monitor },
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
    <div role="group" aria-label="Theme" className="flex gap-2">
      {choices.map(({ value: choice, label, Icon }) => (
        <button
          key={choice}
          type="button"
          aria-pressed={value === choice}
          onClick={() => onChange(choice)}
          className={cn(
            'relative flex min-h-11 w-16 flex-col items-center gap-2 rounded-lg border p-2 text-xs transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus',
            value === choice
              ? 'border-accent bg-surface-muted text-fg'
              : 'border-border text-fg-muted hover:bg-surface-muted',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'flex h-8 w-full items-center justify-center overflow-hidden rounded-sm border border-border',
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
          {value === choice && (
            <Check
              size={12}
              aria-hidden="true"
              className="absolute end-0 top-0 rounded-full bg-surface text-accent"
            />
          )}
        </button>
      ))}
    </div>
  );
}
