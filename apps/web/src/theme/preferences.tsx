import React from 'react';
import { localeDocument, normalizeLocale } from '../lib/i18n.js';
import { personaById, type PersonaId } from '../lib/personas.js';

/**
 * Density and motion, kept beside the theme and persisted per browser.
 *
 *  - **Density** compact scales the whole rem-based layout down by one step.
 *  - **Motion** reduced sets the one motion multiplier `motion.css` reads to its floor. It
 *    starts from the operating system's `prefers-reduced-motion`, and a person can override it.
 *
 * **Focus is gone.** This interface still carries `focus`, but only so a value stored by an
 * older build is ignored: `readPreferences` always returns `false` and no control writes it.
 * The comment here used to describe Focus as a live, persisted mode with a sidebar button and
 * a command-palette toggle, none of which exists. `data-focus` is still written as `off`, and
 * nothing reads it; it is kept because a test clears it and removing the attribute is a wider
 * change than this correction.
 *
 * Density and motion are `data-*` attributes on `<html>` that `index.css` reads, so no
 * component needs to know about them and every token keeps its meaning.
 */
export interface Preferences {
  focus: boolean;
  density: 'comfortable' | 'compact';
  motion: 'full' | 'reduced';
  /** The interface language and text direction, from the shipped locale set. */
  locale: string;
  /** The reader's QA role, which decides what Now leads with; `null` until chosen. */
  persona: PersonaId | null;
}

export const PREFERENCES_KEY = 'lupin-preferences';

function systemLocale(): string {
  return normalizeLocale(typeof navigator === 'undefined' ? null : navigator.language);
}

function systemMotion(): Preferences['motion'] {
  return typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    ? 'reduced'
    : 'full';
}

/** Validated rather than cast: localStorage is a string anyone can edit. */
export function readPreferences(raw: string | null): Preferences {
  const defaults: Preferences = {
    focus: false,
    density: 'comfortable',
    motion: systemMotion(),
    locale: systemLocale(),
    persona: null,
  };
  if (raw === null) return defaults;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      focus: false,
      density: parsed['density'] === 'compact' ? 'compact' : 'comfortable',
      motion:
        parsed['motion'] === 'reduced' || parsed['motion'] === 'full'
          ? parsed['motion']
          : defaults.motion,
      locale:
        typeof parsed['locale'] === 'string' ? normalizeLocale(parsed['locale']) : defaults.locale,
      // A stored role is accepted only when this build still names it; a value from an
      // older build is ignored rather than drawn as a persona that no longer exists.
      persona:
        typeof parsed['persona'] === 'string' && personaById(parsed['persona']) !== undefined
          ? (parsed['persona'] as PersonaId)
          : null,
    };
  } catch {
    return defaults;
  }
}

interface PreferencesState {
  preferences: Preferences;
  update: (change: Partial<Preferences>) => void;
}

const PreferencesContext = React.createContext<PreferencesState>({
  preferences: {
    focus: false,
    density: 'comfortable',
    motion: 'full',
    locale: 'en',
    persona: null,
  },
  update: () => undefined,
});

export function PreferencesProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [preferences, setPreferences] = React.useState<Preferences>(() =>
    readPreferences(localStorage.getItem(PREFERENCES_KEY)),
  );
  React.useEffect(() => {
    const root = document.documentElement;
    root.dataset['focus'] = preferences.focus ? 'on' : 'off';
    root.dataset['density'] = preferences.density;
    root.dataset['motion'] = preferences.motion;
    root.lang = preferences.locale;
    root.dir = localeDocument(preferences.locale).dir;
  }, [preferences]);
  const update = React.useCallback((change: Partial<Preferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...change };
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const value = React.useMemo(() => ({ preferences, update }), [preferences, update]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesState {
  return React.useContext(PreferencesContext);
}
