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
    expect(() => parseTemplateYaml('')).toThrow(/empty/u);
    expect(() => parseTemplateYaml('a: 1\n  - x\n')).toThrow(/unexpected indent/u);
    expect(() => parseTemplateYaml('a:\n  - id: one\n    id: two\n')).toThrow(/repeats key/u);
    expect(() => parseTemplateYaml('a:\n  - id: one\n    broken\n')).toThrow(/key: value/u);
  });

  it('reads every scalar shape, quoted keys and sequences of scalars', () => {
    expect(
      parseTemplateYaml(
        [
          '"quoted:key": "line\\nnext"',
          "'single''key': 'it''s'",
          'a: true',
          'b: false',
          'c: null',
          'd: ~',
          'e:',
          'f: [1, 2]',
          'g: -12.5',
          'h: -12.3.4',
          'i: 12a',
          'j:',
          '  - one',
          '  - two',
          'k:',
          '  nested: 3',
          'l: 4',
          'm: 1.2a',
        ].join('\r\n'),
      ),
    ).toEqual({
      'quoted:key': 'line\nnext',
      "single'key": "it's",
      a: true,
      b: false,
      c: null,
      d: null,
      e: null,
      f: [1, 2],
      g: -12.5,
      h: '-12.3.4',
      i: '12a',
      j: ['one', 'two'],
      k: { nested: 3 },
      l: 4,
      m: '1.2a',
    });
  });

  it('refuses malformed quotes, inline JSON and schema mismatches with the path', () => {
    expect(() => parseTemplateYaml('a: "unterminated')).toThrow(/invalid quoted string/u);
    expect(() => parseTemplateYaml("a: 'unterminated")).toThrow(/unclosed quote/u);
    expect(() => parseTemplateYaml('a: [bad]')).toThrow(/invalid inline JSON/u);
    expect(() => parseTemplateYaml(': value')).toThrow(/key: value/u);
    expect(() => parseDashboardTemplate('name: x\nslug: Bad Slug\nwidgets: []')).toThrow(
      /Dashboard template does not match DashboardBodySchema/u,
    );
    expect(() => parseDashboardTemplate('- one')).toThrow(
      /Dashboard template does not match DashboardBodySchema: template/u,
    );
  });

  it('reads nested sequence mappings, null keys, scalar items and numeric edge strings', () => {
    expect(
      parseTemplateYaml(
        [
          'items:',
          '  - key:',
          '      nested: 1',
          '  - empty:',
          '  - scalar',
          '  - -not-a-pair',
          'a: -',
          'b: ---1',
        ].join('\n'),
      ),
    ).toEqual({
      items: [{ key: { nested: 1 } }, { empty: null }, 'scalar', '-not-a-pair'],
      a: '-',
      b: '---1',
    });
    expect(() => parseTemplateYaml('  a: 1\nb: 2')).toThrow(/unexpected line: b: 2/u);
    expect(() => parseTemplateYaml('items:\n  - id: one\n    - nested')).toThrow(
      /unexpected indent at: - nested/u,
    );
    expect(parseTemplateYaml('a: 1\n- x')).toEqual({ a: 1 });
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
