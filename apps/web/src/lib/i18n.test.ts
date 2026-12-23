import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  LOCALE_IDS,
  formatDateTime,
  formatNumber,
  isRtl,
  normalizeLocale,
  translate,
} from './i18n.js';

describe('i18n locales', () => {
  it('ships at least 20 locales including right-to-left ones', () => {
    expect(LOCALE_IDS.length).toBeGreaterThanOrEqual(20);
    for (const locale of ['ar', 'fa', 'he', 'ur']) expect(isRtl(locale)).toBe(true);
    expect(isRtl('en')).toBe(false);
    expect(LOCALE_IDS).toContain('en');
  });

  it('normalizes a region tag and falls back to English', () => {
    expect(normalizeLocale('he-IL')).toBe('he');
    expect(normalizeLocale('he')).toBe('he');
    expect(normalizeLocale('zh-tw')).toBe('zh-TW');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale(undefined)).toBe(DEFAULT_LOCALE);
    expect(normalizeLocale('xx')).toBe(DEFAULT_LOCALE);
  });

  it('translates known keys and keeps unknown keys visible', () => {
    expect(translate('he', 'nav.home')).toBe('בית');
    expect(translate('en', 'nav.home')).toBe('Home');
    expect(translate('he', 'missing.key')).toBe('missing.key');
    expect(translate('xx', 'common.save')).toBe('Save');
  });

  it('formats dates in the requested time zone and numbers by locale', () => {
    const instant = '2026-12-19T12:00:00.000Z';
    const utc = formatDateTime(instant, 'en', 'UTC');
    const tokyo = formatDateTime(instant, 'en', 'Asia/Tokyo');
    expect(utc).not.toBe(tokyo);
    expect(tokyo).toMatch(/9:00/u);
    expect(formatNumber(1234.5, 'de', { maximumFractionDigits: 1 })).toBe('1.234,5');
  });
});
