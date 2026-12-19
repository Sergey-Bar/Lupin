import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TMS_FORMATS, exportTms, importTms, type TmsFormat } from './tms-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.resolve(here, '..', '..', '..', 'tests', 'fixtures', 'tms');

function fixture(format: TmsFormat): unknown {
  return JSON.parse(readFileSync(path.join(fixtures, `${format}.json`), 'utf8')) as unknown;
}

describe('test-management importers', () => {
  it.each(TMS_FORMATS)(
    'reads the native %s fixture into the same two normalised cases',
    (format) => {
      const document = importTms(format, fixture(format));
      const cases = document.suites.flatMap((entry) => entry.cases);
      expect(cases).toHaveLength(2);
      expect(cases.map((entry) => entry.title)).toEqual([
        'Valid card completes an order',
        'Expired card is refused',
      ]);
      expect(cases.map((entry) => entry.priority)).toEqual(['high', 'medium']);
      expect(cases[0]?.tags).toEqual(['REQ-1', 'smoke']);
      expect(cases[0]?.steps).toEqual([
        { action: 'Open checkout', expected: 'Form is shown' },
        { action: 'Pay with a valid card', expected: 'Order is confirmed' },
      ]);
      expect(cases.every((entry) => entry.suite === 'Checkout')).toBe(true);
    },
  );

  it.each(TMS_FORMATS)(
    'round-trips the normalised %s document through its own exporter',
    (format) => {
      const first = importTms(format, fixture(format));
      const second = importTms(format, exportTms(first));
      expect(second).toEqual(first);
    },
  );

  it('reads defensive field shapes and refuses to invent a title', () => {
    const doc = importTms('xray', {
      tests: [
        { key: 'k-1', summary: '  ', steps: [] },
        { key: 7, summary: 'From a number', priority: { name: 'low' } },
      ],
    });
    const cases = doc.suites.flatMap((entry) => entry.cases);
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ externalId: '7', title: 'From a number', priority: 'low' });
    expect(importTms('zephyr', null)).toEqual({ format: 'zephyr', suites: [] });
  });
});
