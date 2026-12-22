import type { ReactNode } from 'react';
import { ThemePicker } from './ThemePicker.js';
import React from 'react';
import { PALETTE_OPTIONS, Select, isPalette } from '@lupin/ui';
import { PageBody, PageFrame, PageHeader, Panel, Segmented } from './kit.js';
import { useTheme } from '../theme/ThemeProvider.js';
import { usePreferences } from '../theme/preferences.js';
import { LOCALE_IDS, localeDocument } from '../lib/i18n.js';
import { SetupChecklist, type SetupChecklistSource } from './SetupChecklist.js';

/**
 * Settings — the one place a reader changes how the product behaves.
 *
 * A destination, not a floating modal, so it reuses the no-scroll shell, the manifest,
 * the command palette and the sidebar that every other section uses. Its pages are listed by
 * the sidebar's Settings mode from the manifest; each is its own page under
 * `/dashboard/settings/*`. Appearance is the landing, because it is the one surface every
 * reader may change regardless of role.
 */

/**
 * Appearance: theme, and the three quiet modes. Each control writes the context the shell
 * already reads (`useTheme` sets `data-theme`; `usePreferences` sets `data-focus`,
 * `data-density`, `data-motion` on `<html>`), so the change is visible the instant it is
 * made and is kept per browser — the right scope for a desktop instrument where each device
 * reads the way it needs. This is the first surface that gathers all four in one place;
 * until now focus, density and motion were only reachable from the command palette.
 */
export function SettingsAppearancePage({
  setup,
  navigation,
}: {
  navigation?: ReactNode;
  /** The setup line, while setup is unfinished; it left Home so Home is one decision. */
  setup?: SetupChecklistSource;
} = {}): React.ReactElement {
  const { theme, setTheme, palette, setPalette } = useTheme();
  const { preferences, update } = usePreferences();
  return (
    <PageFrame data-testid="settings-appearance-page" className="gap-4 sm:gap-6">
      <PageHeader title="Settings" />
      <PageBody className="grid auto-rows-min gap-5 xl:grid-cols-2">
        {navigation}
        {setup === undefined ? null : (
          <div className="xl:col-span-2">
            <SetupChecklist source={setup} />
          </div>
        )}
        <h2 className="mt-4 text-xl font-semibold tracking-tight xl:col-span-2">Appearance</h2>
        <Panel title="Theme" action={<ThemePicker value={theme} onChange={setTheme} />}>
          <p className="max-w-measure text-sm text-fg-muted">
            Auto follows your device and changes with it.
          </p>
        </Panel>

        <Panel
          title="Palette"
          action={
            <Select
              data-testid="palette-select"
              aria-label="Palette"
              containerClassName="w-48"
              value={palette}
              onChange={(event) => {
                if (isPalette(event.target.value)) setPalette(event.target.value);
              }}
              options={PALETTE_OPTIONS.map((option) => ({
                value: option.value,
                label: option.label,
              }))}
            />
          }
        >
          <p className="max-w-measure text-sm text-fg-muted">
            Lupin&rsquo;s own colours, or an OpenCode theme. Every palette is dark.
          </p>
        </Panel>

        <Panel
          title="Density"
          action={
            <Segmented<'comfortable' | 'compact'>
              label="Density"
              value={preferences.density}
              onChange={(value) => update({ density: value })}
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
              ]}
            />
          }
        >
          <p className="max-w-measure text-sm text-fg-muted">
            Compact fits more on a small screen.
          </p>
        </Panel>

        <Panel
          title="Motion"
          action={
            <Segmented<'full' | 'reduced'>
              label="Motion"
              value={preferences.motion}
              onChange={(value) => update({ motion: value })}
              options={[
                { value: 'full', label: 'Full' },
                { value: 'reduced', label: 'Reduced' },
              ]}
            />
          }
        >
          <p className="max-w-measure text-sm text-fg-muted">
            Reduced keeps animation to a minimum. It starts from your device setting.
          </p>
        </Panel>

        <Panel
          title="Language"
          action={
            <Select
              data-testid="language-select"
              aria-label="Language"
              containerClassName="w-48"
              value={preferences.locale}
              onChange={(event) => update({ locale: event.target.value })}
              options={LOCALE_IDS.map((locale) => ({
                value: locale,
                label: localeDocument(locale).name,
              }))}
            />
          }
        >
          <p className="max-w-measure text-sm text-fg-muted">
            Sets the language of the navigation and the page direction; dates and numbers use the
            chosen locale too.
          </p>
        </Panel>
      </PageBody>
    </PageFrame>
  );
}
