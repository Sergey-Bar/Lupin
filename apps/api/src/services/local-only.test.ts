import { describe, expect, it } from 'vitest';
import { SETTINGS } from '@lupin/shared-contracts';
import { LOCAL_ONLY_OUTBOUND_SETTING_KEYS, isLocalOnlyOutboundSetting } from './local-only.js';

describe('the local-only egress policy', () => {
  it('never treats the local model base URL as an outbound integration', () => {
    expect(isLocalOnlyOutboundSetting('ai.ollamaBaseUrl')).toBe(false);
    expect(LOCAL_ONLY_OUTBOUND_SETTING_KEYS.has('ai.ollamaBaseUrl')).toBe(false);
  });

  it('counts every other configured AI endpoint or credential as outbound', () => {
    expect(isLocalOnlyOutboundSetting('ai.gatewayUrl')).toBe(true);
    expect(isLocalOnlyOutboundSetting('ai.apiKey')).toBe(true);
  });

  it('derives the outbound set from the settings registry, not a second hand-written list', () => {
    const expected = SETTINGS.filter(
      (setting) =>
        setting.defaultValue === undefined &&
        (setting.kind === 'url' || setting.secret) &&
        (setting.group === 'integrations' ||
          setting.group === 'identity' ||
          (setting.group === 'ai' && setting.key !== 'ai.ollamaBaseUrl')),
    ).map((setting) => setting.key);
    expect([...LOCAL_ONLY_OUTBOUND_SETTING_KEYS].sort()).toEqual(expected.sort());
  });
});
