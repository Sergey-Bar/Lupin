/**
 * Test-management imports: one normalised case model, five native exporters/importers.
 *
 * The five incumbents (TestRail, Xray, QTest, Zephyr, Azure Test Plans) describe the same
 * object with different field names, so each adapter reads its own native JSON into
 * `ImportedCase` and writes the same supported subset back. The round trip is lossless for
 * that subset and says so: fields outside the subset are not guessed. Each adapter reads
 * defensively (a missing or mistyped field is empty rather than a throw), because real
 * exports are inconsistent.
 */
export const TMS_FORMATS = ['testrail', 'xray', 'qtest', 'zephyr', 'azure'] as const;
export type TmsFormat = (typeof TMS_FORMATS)[number];

export interface ImportedStep {
  action: string;
  expected: string;
}

export interface ImportedCase {
  externalId: string;
  title: string;
  suite: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  tags: string[];
  steps: ImportedStep[];
}

export interface ImportedSuite {
  suite: string;
  cases: ImportedCase[];
}

export interface TmsDocument {
  format: TmsFormat;
  suites: ImportedSuite[];
}

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function priorityOf(value: unknown): ImportedCase['priority'] {
  const raw = typeof value === 'number' ? value : text(value).toLowerCase();
  if (raw === 1 || raw === '1' || raw === 'low' || raw === 'p3') return 'low';
  if (raw === 2 || raw === '2' || raw === 'medium' || raw === 'normal' || raw === 'p2')
    return 'medium';
  if (raw === 3 || raw === '3' || raw === 'high' || raw === 'p1') return 'high';
  if (raw === 4 || raw === '4' || raw === 'urgent' || raw === 'critical' || raw === 'p0')
    return 'urgent';
  return 'medium';
}

function priorityId(priority: ImportedCase['priority']): number {
  return priority === 'low' ? 1 : priority === 'medium' ? 2 : priority === 'high' ? 3 : 4;
}

function priorityLabel(priority: ImportedCase['priority']): string {
  return priority === 'low'
    ? 'Low'
    : priority === 'medium'
      ? 'Medium'
      : priority === 'high'
        ? 'High'
        : 'Urgent';
}

function splitTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(text).filter((entry) => entry !== '');
  const raw = text(value);
  return raw === ''
    ? []
    : raw
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry !== '');
}

function normalSteps(value: unknown, actionKey: string, expectedKey: string): ImportedStep[] {
  return list(value)
    .map(record)
    .filter((entry): entry is Json => entry !== null)
    .map((entry) => ({
      action: text(entry[actionKey]),
      expected: text(entry[expectedKey]),
    }))
    .filter((step) => step.action !== '' || step.expected !== '');
}

function sortCases(cases: ImportedCase[]): ImportedCase[] {
  return cases
    .map((entry) => ({
      ...entry,
      tags: [...new Set(entry.tags)].sort(),
    }))
    .sort((left, right) => left.externalId.localeCompare(right.externalId));
}

function xmlDecode(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
    .trim();
}

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function azureSteps(value: unknown): ImportedStep[] {
  const raw = text(value);
  const open = '<parameterizedString';
  const close = '</parameterizedString>';
  const values: string[] = [];
  let position = 0;
  while (position < raw.length) {
    const start = raw.indexOf(open, position);
    if (start === -1) break;
    const openEnd = raw.indexOf('>', start + open.length);
    if (openEnd === -1) break;
    const end = raw.indexOf(close, openEnd + 1);
    if (end === -1) break;
    values.push(xmlDecode(raw.slice(openEnd + 1, end)));
    position = end + close.length;
  }
  const steps: ImportedStep[] = [];
  for (let index = 0; index < values.length; index += 2) {
    steps.push({ action: values[index] ?? '', expected: values[index + 1] ?? '' });
  }
  return steps.filter((step) => step.action !== '' || step.expected !== '');
}

function azureStepsXml(steps: ImportedStep[]): string {
  const body = steps
    .map(
      (step, index) =>
        `<step id="${String(index + 1)}" type="ValidateStep">` +
        `<parameterizedString isformatted="true">${xmlEscape(step.action)}</parameterizedString>` +
        `<parameterizedString isformatted="true">${xmlEscape(step.expected)}</parameterizedString>` +
        `</step>`,
    )
    .join('');
  return `<steps id="0" last="${String(steps.length)}">${body}</steps>`;
}

function azurePriority(value: unknown): ImportedCase['priority'] {
  const raw = typeof value === 'number' ? value : text(value).toLowerCase();
  if (raw === 1 || raw === '1') return 'urgent';
  if (raw === 2 || raw === '2') return 'high';
  if (raw === 3 || raw === '3') return 'medium';
  if (raw === 4 || raw === '4') return 'low';
  return priorityOf(value);
}

function azurePriorityId(priority: ImportedCase['priority']): number {
  return priority === 'urgent' ? 1 : priority === 'high' ? 2 : priority === 'medium' ? 3 : 4;
}

function azureSuite(areaPath: string, fallback: string): string {
  const parts = areaPath.split(/[\\/]/u).filter((part) => part !== '');
  const last = parts[parts.length - 1];
  return last === undefined || last === '' ? fallback : last;
}

export function importTms(format: TmsFormat, input: unknown): TmsDocument {
  const root = record(input) ?? {};
  if (format === 'testrail') {
    const suite = text(record(root['suite'])?.['name']) || 'TestRail';
    const cases = list(root['cases']).flatMap((item): ImportedCase[] => {
      const entry = record(item);
      if (entry === null) return [];
      const title = text(entry['title']);
      if (title === '') return [];
      return [
        {
          externalId: text(entry['id']),
          title,
          suite,
          priority: priorityOf(entry['priority_id'] ?? entry['priority']),
          tags: splitTags(entry['refs'] ?? entry['tags']),
          steps: normalSteps(entry['custom_steps_separated'], 'content', 'expected'),
        },
      ];
    });
    return { format, suites: [{ suite, cases: sortCases(cases) }] };
  }
  if (format === 'xray') {
    const cases = list(root['tests']).flatMap((item): ImportedCase[] => {
      const entry = record(item);
      if (entry === null) return [];
      const title = text(entry['summary']);
      if (title === '') return [];
      const suite = text(record(entry['testType'])?.['name']) || 'Xray';
      return [
        {
          externalId: text(entry['key']),
          title,
          suite,
          priority: priorityOf(record(entry['priority'])?.['name'] ?? entry['priority']),
          tags: splitTags(entry['labels'] ?? entry['tags']),
          steps: normalSteps(entry['steps'], 'action', 'result'),
        },
      ];
    });
    const bySuite = new Map<string, ImportedCase[]>();
    for (const item of cases) bySuite.set(item.suite, [...(bySuite.get(item.suite) ?? []), item]);
    return {
      format,
      suites: [...bySuite.entries()]
        .map(([suite, listCases]) => ({ suite, cases: sortCases(listCases) }))
        .sort((left, right) => left.suite.localeCompare(right.suite)),
    };
  }
  if (format === 'qtest') {
    const moduleName = text(root['module']) || 'QTest';
    const cases = list(root['test_cases']).flatMap((item): ImportedCase[] => {
      const entry = record(item);
      if (entry === null) return [];
      const title = text(entry['name']);
      if (title === '') return [];
      const priority = list(entry['properties'])
        .map(record)
        .filter((entry): entry is Json => entry !== null)
        .find((entry) => text(entry['field']).toLowerCase() === 'priority');
      const tags = list(entry['properties'])
        .map(record)
        .filter((entry): entry is Json => entry !== null)
        .find((entry) => text(entry['field']).toLowerCase() === 'tags');
      return [
        {
          externalId: text(entry['id']),
          title,
          suite: moduleName,
          priority: priorityOf(priority?.['value']),
          tags: splitTags(tags?.['value'] ?? entry['tags']),
          steps: normalSteps(entry['test_steps'], 'description', 'expected'),
        },
      ];
    });
    return { format, suites: [{ suite: moduleName, cases: sortCases(cases) }] };
  }
  if (format === 'azure') {
    const planName = text(record(root['testPlan'])?.['name']) || 'Azure Test Plans';
    const cases = list(root['workItems']).flatMap((item): ImportedCase[] => {
      const entry = record(item);
      if (entry === null) return [];
      const fields = record(entry['fields']) ?? {};
      const title = text(fields['System.Title']);
      if (title === '') return [];
      return [
        {
          externalId: text(entry['id']),
          title,
          suite: azureSuite(text(fields['System.AreaPath']), planName),
          priority: azurePriority(fields['Microsoft.VSTS.Common.Priority']),
          tags: splitTags(text(fields['System.Tags']).replaceAll(';', ',')),
          steps: azureSteps(fields['Microsoft.VSTS.TCM.Steps']),
        },
      ];
    });
    const bySuite = new Map<string, ImportedCase[]>();
    for (const item of cases) bySuite.set(item.suite, [...(bySuite.get(item.suite) ?? []), item]);
    return {
      format,
      suites: [...bySuite.entries()]
        .map(([suite, listCases]) => ({ suite, cases: sortCases(listCases) }))
        .sort((left, right) => left.suite.localeCompare(right.suite)),
    };
  }
  const cases = list(root['testCases']).flatMap((item): ImportedCase[] => {
    const entry = record(item);
    if (entry === null) return [];
    const title = text(entry['name']);
    if (title === '') return [];
    return [
      {
        externalId: text(entry['key']),
        title,
        suite: text(entry['folder']) || 'Zephyr',
        priority: priorityOf(entry['priority']),
        tags: splitTags(entry['labels'] ?? entry['tags']),
        steps: normalSteps(entry['steps'], 'action', 'expected'),
      },
    ];
  });
  const bySuite = new Map<string, ImportedCase[]>();
  for (const item of cases) bySuite.set(item.suite, [...(bySuite.get(item.suite) ?? []), item]);
  return {
    format,
    suites: [...bySuite.entries()]
      .map(([suite, listCases]) => ({ suite, cases: sortCases(listCases) }))
      .sort((left, right) => left.suite.localeCompare(right.suite)),
  };
}

export function exportTms(document: TmsDocument): unknown {
  const all = document.suites.flatMap((entry) => entry.cases);
  if (document.format === 'testrail') {
    return {
      suite: { name: document.suites[0]?.suite ?? 'TestRail' },
      cases: all.map((entry, index) => ({
        id: /^\d+$/u.test(entry.externalId) ? Number(entry.externalId) : index + 1,
        title: entry.title,
        priority_id: priorityId(entry.priority),
        refs: entry.tags.join(','),
        custom_steps_separated: entry.steps.map((step) => ({
          content: step.action,
          expected: step.expected,
        })),
      })),
    };
  }
  if (document.format === 'xray') {
    return {
      tests: all.map((entry) => ({
        key: entry.externalId,
        summary: entry.title,
        testType: { name: entry.suite },
        priority: { name: priorityLabel(entry.priority) },
        labels: entry.tags,
        steps: entry.steps.map((step) => ({
          action: step.action,
          data: '',
          result: step.expected,
        })),
      })),
    };
  }
  if (document.format === 'qtest') {
    return {
      module: document.suites[0]?.suite ?? 'QTest',
      test_cases: all.map((entry) => ({
        id: entry.externalId,
        name: entry.title,
        properties: [
          { field: 'Priority', value: priorityLabel(entry.priority) },
          { field: 'Tags', value: entry.tags.join(',') },
        ],
        test_steps: entry.steps.map((step) => ({
          description: step.action,
          expected: step.expected,
        })),
      })),
    };
  }
  if (document.format === 'azure') {
    return {
      testPlan: { name: document.suites[0]?.suite ?? 'Azure Test Plans' },
      workItems: all.map((entry) => ({
        id: /^\d+$/u.test(entry.externalId) ? Number(entry.externalId) : entry.externalId,
        fields: {
          'System.Title': entry.title,
          'System.AreaPath': `Project\\${entry.suite}`,
          'Microsoft.VSTS.Common.Priority': azurePriorityId(entry.priority),
          'System.Tags': entry.tags.join('; '),
          'Microsoft.VSTS.TCM.Steps': azureStepsXml(entry.steps),
        },
      })),
    };
  }
  return {
    projectKey: 'LUP',
    testCases: all.map((entry) => ({
      key: entry.externalId,
      name: entry.title,
      folder: entry.suite,
      priority: priorityLabel(entry.priority),
      labels: entry.tags,
      steps: entry.steps.map((step) => ({ action: step.action, expected: step.expected })),
    })),
  };
}
