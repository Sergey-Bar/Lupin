import { describe, expect, it } from 'vitest';
import { REPORT_FORMATS } from '@lupin/shared-contracts';
import { adapterForFormat, RESULT_ADAPTERS } from './registry.js';

describe('the result-adapter registry', () => {
  it('has exactly one adapter for every declared report format', () => {
    const declared = REPORT_FORMATS.map((format) => format.id).sort();
    expect(Object.keys(RESULT_ADAPTERS).sort()).toEqual(declared);
  });

  it('returns the table’s own instance, so identity checks compare the same parser', () => {
    for (const format of REPORT_FORMATS) {
      expect(adapterForFormat(format.id)).toBe(RESULT_ADAPTERS[format.id]);
    }
  });

  it('exposes a parse function on every adapter', () => {
    for (const adapter of Object.values(RESULT_ADAPTERS)) {
      expect(typeof adapter.parse).toBe('function');
    }
  });
});
