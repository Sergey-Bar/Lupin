import { describe, expect, it } from 'vitest';
import { PREFERENCES_KEY, readPreferences } from './preferences.js';

describe('preferences locale', () => {
  it('reads a stored language, normalizes a region tag and refuses an unknown one', () => {
    expect(readPreferences(JSON.stringify({ locale: 'he-IL' })).locale).toBe('he');
    expect(readPreferences(JSON.stringify({ locale: 'xx' })).locale).toBe('en');
    expect(readPreferences(JSON.stringify({ locale: 3 })).locale).toBe('en');
    expect(readPreferences(JSON.stringify({ density: 'compact' })).locale).toBe('en');
  });

  it('keeps the stored key name stable', () => {
    expect(PREFERENCES_KEY).toBe('lupin-preferences');
  });
});
