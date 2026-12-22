import React from 'react';
import { navTree, type NavGroup, type SectionId } from '../route-manifest.js';
import { translate } from '../lib/i18n.js';
import { usePreferences } from '../theme/preferences.js';

const SECTION_LABEL_KEYS: Record<SectionId, string> = {
  now: 'nav.home',
  runs: 'nav.runs',
  tests: 'nav.tests',
  health: 'nav.health',
  settings: 'nav.settings',
};

/** The navigation tree with its place names in the chosen locale. */
export function useLocalizedNavTree(
  role: Parameters<typeof navTree>[0],
  localOnly: Parameters<typeof navTree>[1],
): NavGroup[] {
  const { preferences } = usePreferences();
  return React.useMemo(
    () =>
      navTree(role, localOnly).map((group) => {
        const key = SECTION_LABEL_KEYS[group.id];
        const label = translate(preferences.locale, key);
        return label === key ? group : { ...group, label };
      }),
    [role, localOnly, preferences.locale],
  );
}
