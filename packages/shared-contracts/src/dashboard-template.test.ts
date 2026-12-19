import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseDashboardTemplate, parseTemplateYaml } from './dashboard-template.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const templatesDir = path.resolve(here, '..', '..', '..', 'dashboards', 'templates');

describe('the dashboard YAML reader', () => {
  it('reads nested mappings, sequences, quoted values and inline JSON', () => {
    const parsed = parseTemplateYaml(
      [
        '# a comment',
        'name: Board',
        'slug: board',
        'widgets:',
        '  - id: one',
        '    type: stat',
        '    title: "One: quoted"',
        '    metric: tests',
        '    config: {"a":[1,2]}',
        '  - id: two',
        '    type: markdown',
        '    title: Note',
      ].join('\n'),
    );
    expect(parsed).toEqual({
      name: 'Board',
      slug: 'board',
      widgets: [
        { id: 'one', type: 'stat', title: 'One: quoted', metric: 'tests', config: { a: [1, 2] } },
        { id: 'two', type: 'markdown', title: 'Note' },
      ],
    });
  });

  it('refuses tabs, duplicate keys and stray lines rather than dropping them', () => {
    expect(() => parseTemplateYaml('name: x\n\tslug: y\n')).toThrow(/tabs/u);
    expect(() => parseTemplateYaml('name: x\nname: y\n')).toThrow(/repeats key/u);
    expect(() => parseTemplateYaml('name: x\n  slug: y\n')).toThrow(/unexpected indent/u);
    expect(() => parseTemplateYaml('name: x\nnot a pair\n')).toThrow(/key: value/u);
  });

  it('keeps every shipped template a valid DashboardBody', () => {
    const files = readdirSync(templatesDir)
      .filter((name) => /\.ya?ml$/u.test(name))
      .sort();
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const file of files) {
      const body = parseDashboardTemplate(readFileSync(path.join(templatesDir, file), 'utf8'));
      expect(body.slug, file).toMatch(/^[a-z0-9-]+$/u);
      expect(body.widgets.length, file).toBeGreaterThanOrEqual(3);
      expect(new Set(body.widgets.map((widget) => widget.id)).size, file).toBe(body.widgets.length);
    }
  });
});
