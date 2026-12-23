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

  it('normalises every priority spelling and export label', () => {
    const values: unknown[] = [
      1,
      '1',
      'low',
      'p3',
      2,
      '2',
      'medium',
      'normal',
      'p2',
      3,
      '3',
      'high',
      'p1',
      4,
      '4',
      'urgent',
      'critical',
      'p0',
      'unknown',
    ];
    const doc = importTms('xray', {
      tests: values.map((value, index) => ({
        key: `K${String(index).padStart(2, '0')}`,
        summary: `Case ${String(index)}`,
        priority: { name: value },
      })),
    });
    const cases = doc.suites.flatMap((entry) => entry.cases);
    expect(cases.map((entry) => entry.priority)).toEqual([
      'low',
      'low',
      'low',
      'low',
      'medium',
      'medium',
      'medium',
      'medium',
      'medium',
      'high',
      'high',
      'high',
      'high',
      'urgent',
      'urgent',
      'urgent',
      'urgent',
      'urgent',
      'medium',
    ]);

    const priorities = ['low', 'medium', 'high', 'urgent'] as const;
    const exported = {
      format: 'testrail' as const,
      suites: [
        {
          suite: 'S',
          cases: priorities.map((priority, index) => ({
            externalId: index === 0 ? '42' : `EXT-${String(index)}`,
            title: `T${String(index)}`,
            suite: 'S',
            priority,
            tags: ['a'],
            steps: [{ action: 'A', expected: 'E' }],
          })),
        },
      ],
    };
    expect(exportTms(exported)).toMatchObject({
      suite: { name: 'S' },
      cases: [
        { id: 42, priority_id: 1 },
        { id: 2, priority_id: 2 },
        { id: 3, priority_id: 3 },
        { id: 4, priority_id: 4 },
      ],
    });
    expect(exportTms({ ...exported, format: 'xray' })).toMatchObject({
      tests: [
        { priority: { name: 'Low' } },
        { priority: { name: 'Medium' } },
        { priority: { name: 'High' } },
        { priority: { name: 'Urgent' } },
      ],
    });
    const qtest = exportTms({ ...exported, format: 'qtest' }) as {
      module: string;
      test_cases: Array<{ properties: Array<{ field: string; value: string }> }>;
    };
    expect(qtest.module).toBe('S');
    expect(qtest.test_cases.map((entry) => entry.properties[0]?.value)).toEqual([
      'Low',
      'Medium',
      'High',
      'Urgent',
    ]);
    expect(exportTms({ ...exported, format: 'zephyr' })).toMatchObject({
      testCases: [
        { priority: 'Low' },
        { priority: 'Medium' },
        { priority: 'High' },
        { priority: 'Urgent' },
      ],
    });
  });

  it('skips malformed rows and reads the defensive shapes in every format', () => {
    const testrail = importTms('testrail', {
      suite: { name: 7 },
      cases: [
        null,
        { id: 1, title: ' ' },
        {
          id: 'x',
          title: 'ok',
          priority_id: 5,
          refs: ' b, , a ',
          custom_steps_separated: [
            null,
            { content: ' ', expected: '' },
            { content: 'Go', expected: 'Done' },
          ],
        },
      ],
    });
    expect(testrail.suites[0]?.cases[0]).toMatchObject({
      externalId: 'x',
      title: 'ok',
      priority: 'medium',
      tags: ['a', 'b'],
      steps: [{ action: 'Go', expected: 'Done' }],
    });
    const qtest = importTms('qtest', {
      module: '',
      test_cases: [
        null,
        { id: 2, name: ' ' },
        {
          id: 3,
          name: 'ok',
          properties: [
            null,
            { field: 'priority', value: 'urgent' },
            { field: 'tags', value: 'x,y' },
          ],
          test_steps: [null, { description: 'd', expected: 'e' }],
        },
      ],
    });
    expect(qtest.suites[0]?.suite).toBe('QTest');
    expect(qtest.suites[0]?.cases[0]).toMatchObject({
      externalId: '3',
      priority: 'urgent',
      tags: ['x', 'y'],
    });
    const zephyr = importTms('zephyr', {
      testCases: [
        null,
        { key: 'z', name: ' ' },
        { key: 'z2', name: 'ok', labels: [' b ', 'a'], steps: [{ action: 'a', expected: 'e' }] },
      ],
    });
    expect(zephyr.suites[0]?.suite).toBe('Zephyr');
    expect(zephyr.suites[0]?.cases[0]).toMatchObject({ tags: ['a', 'b'] });
    expect(importTms('testrail', {}).suites[0]?.suite).toBe('TestRail');
    expect(importTms('xray', {}).suites).toEqual([]);
  });

  it('reads fallback field names and sorts multiple suites in xray and zephyr', () => {
    const testrail = importTms('testrail', {
      cases: [{ id: 't1', title: 'T', priority: 5, tags: ['x'], custom_steps_separated: [] }],
    });
    expect(testrail.suites[0]?.cases[0]).toMatchObject({
      priority: 'medium',
      tags: ['x'],
    });
    const xray = importTms('xray', {
      tests: [
        null,
        { key: 'x2', summary: 'B', testType: { name: 'Zed' }, priority: 'low' },
        { key: 'x1', summary: 'A', testType: { name: 'Alpha' }, priority: 'unknown' },
      ],
    });
    expect(xray.suites.map((entry) => entry.suite)).toEqual(['Alpha', 'Zed']);
    expect(xray.suites[1]?.cases[0]).toMatchObject({ priority: 'low' });
    const qtest = importTms('qtest', {
      test_cases: [{ id: 1, name: 'Q', tags: 'fallback', priority: 'high' }],
    });
    expect(qtest.suites[0]?.cases[0]).toMatchObject({
      priority: 'medium',
      tags: ['fallback'],
    });
    const zephyr = importTms('zephyr', {
      testCases: [
        { key: 'z2', name: 'Z', folder: 'Beta', tags: 'b' },
        { key: 'z1', name: 'A', folder: 'Alpha', tags: 'a' },
      ],
    });
    expect(zephyr.suites.map((entry) => entry.suite)).toEqual(['Alpha', 'Beta']);
    expect(zephyr.suites[1]?.cases[0]).toMatchObject({ tags: ['b'] });
  });

  it('reads Azure edge shapes: missing plan, malformed steps, missing titles and several suites', () => {
    const doc = importTms('azure', {
      workItems: [
        'not an object',
        {
          id: 1,
          fields: {
            'System.Title': 'No suite',
            'Microsoft.VSTS.Common.Priority': 1,
            'System.Tags': 'b; a',
            'Microsoft.VSTS.TCM.Steps': '<parameterizedString>only an action</parameterizedString>',
          },
        },
        {
          id: 2,
          fields: {
            'System.Title': 'Alpha case',
            'System.AreaPath': 'Project\\Alpha',
            'Microsoft.VSTS.Common.Priority': '4',
            'Microsoft.VSTS.TCM.Steps':
              '<parameterizedString>&lt;x&gt;</parameterizedString><parameterizedString>&amp;</parameterizedString>',
          },
        },
        {
          id: 3,
          fields: {
            'System.Title': 'Zeta case',
            'System.AreaPath': 'Project\\Zeta',
            'Microsoft.VSTS.Common.Priority': 2,
            'Microsoft.VSTS.TCM.Steps': '<parameterizedString>unterminated',
          },
        },
        {
          id: 4,
          fields: {
            'System.Title': 'Broken tag',
            'Microsoft.VSTS.TCM.Steps': '<parameterizedString',
          },
        },
        { id: 5, fields: { 'System.Title': '' } },
        { id: 6 },
        {
          id: 7,
          fields: {
            'System.Title': 'Expected only',
            'System.AreaPath': 'Project\\Beta',
            'Microsoft.VSTS.TCM.Steps':
              '<parameterizedString></parameterizedString><parameterizedString>expected only</parameterizedString>',
          },
        },
      ],
    });
    expect(doc.suites.map((entry) => entry.suite)).toEqual([
      'Alpha',
      'Azure Test Plans',
      'Beta',
      'Zeta',
    ]);
    const cases = doc.suites.flatMap((entry) => entry.cases);
    expect(cases).toHaveLength(5);
    expect(cases.find((entry) => entry.title === 'Expected only')).toMatchObject({
      steps: [{ action: '', expected: 'expected only' }],
    });
    expect(cases.find((entry) => entry.title === 'No suite')).toMatchObject({
      priority: 'urgent',
      tags: ['a', 'b'],
      steps: [{ action: 'only an action', expected: '' }],
    });
    expect(cases.find((entry) => entry.title === 'Alpha case')).toMatchObject({
      priority: 'low',
      steps: [{ action: '<x>', expected: '&' }],
    });
    expect(cases.find((entry) => entry.title === 'Zeta case')).toMatchObject({
      priority: 'high',
      steps: [],
    });
    expect(cases.find((entry) => entry.title === 'Broken tag')?.steps).toEqual([]);
  });

  it('exports Azure priority ids, non-numeric ids and an empty plan', () => {
    const cases = (['low', 'medium', 'high', 'urgent'] as const).map((priority, index) => ({
      externalId: index === 0 ? 'EXT-1' : String(index),
      title: `T${String(index)}`,
      suite: 'S',
      priority,
      tags: [],
      steps: [],
    }));
    const exported = exportTms({
      format: 'azure',
      suites: [{ suite: 'S', cases }],
    }) as {
      testPlan: { name: string };
      workItems: Array<{ id: unknown; fields: Record<string, unknown> }>;
    };
    expect(exported.testPlan.name).toBe('S');
    expect(exported.workItems.map((item) => item.fields['Microsoft.VSTS.Common.Priority'])).toEqual(
      [4, 3, 2, 1],
    );
    expect(exported.workItems[0]?.id).toBe('EXT-1');
    expect(exported.workItems[1]?.id).toBe(1);
    expect(exportTms({ format: 'azure', suites: [] })).toMatchObject({
      testPlan: { name: 'Azure Test Plans' },
      workItems: [],
    });
  });

  it('exports empty suites with the default labels', () => {
    expect(exportTms({ format: 'azure', suites: [] })).toMatchObject({
      testPlan: { name: 'Azure Test Plans' },
      workItems: [],
    });
    expect(exportTms({ format: 'testrail', suites: [] })).toMatchObject({
      suite: { name: 'TestRail' },
      cases: [],
    });
    expect(exportTms({ format: 'qtest', suites: [] })).toMatchObject({
      module: 'QTest',
      test_cases: [],
    });
    expect(exportTms({ format: 'xray', suites: [] })).toEqual({ tests: [] });
    expect(exportTms({ format: 'zephyr', suites: [] })).toEqual({
      projectKey: 'LUP',
      testCases: [],
    });
  });
});
