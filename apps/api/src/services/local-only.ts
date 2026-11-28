import { SETTINGS } from '@lupin/shared-contracts';

/**
 * The product settings that reach somebody else's service when they are set.
 *
 * Derived from the settings registry rather than written out again: a second hand-maintained
 * list is the one a new integration is missing from, and the startup policy and the settings
 * writer would then disagree about the same install. A built-in default is not a
 * configuration, a local model is not outbound, and an integer or a model name dials nothing.
 */
export const LOCAL_ONLY_OUTBOUND_SETTING_KEYS: ReadonlySet<string> = new Set(
  SETTINGS.filter(
    (setting) =>
      setting.defaultValue === undefined &&
      (setting.kind === 'url' || setting.secret === true) &&
      (setting.group === 'integrations' ||
        setting.group === 'identity' ||
        (setting.group === 'ai' && setting.key !== 'ai.ollamaBaseUrl')),
  ).map((setting) => setting.key),
);

export function isLocalOnlyOutboundSetting(key: string): boolean {
  return LOCAL_ONLY_OUTBOUND_SETTING_KEYS.has(key);
}
