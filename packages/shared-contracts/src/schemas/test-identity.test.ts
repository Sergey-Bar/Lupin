import { describe, expect, it } from 'vitest';
import {
  parseTestIdentity,
  storedTestIdentity,
  testIdentity,
  testRowKey,
} from './test-identity.js';

describe('storedTestIdentity', () => {
  it('uses the stored identity when a row has one', () => {
    expect(
      storedTestIdentity({ stableId: 'a.spec.ts › d › t [webkit]', file: 'a.spec.ts', title: 't' }),
    ).toBe('a.spec.ts › d › t [webkit]');
  });

  it('derives the legacy identity for a row recorded before the identity existed', () => {
    // The 0045 backfill writes exactly `testIdentity({ file, title })` for these rows, so the
    // two readings of an old row agree and its history does not split at the migration.
    for (const stableId of [undefined, null, '']) {
      expect(storedTestIdentity({ stableId, file: 'a.spec.ts', title: 'logs in' })).toBe(
        testIdentity({ file: 'a.spec.ts', title: 'logs in' }),
      );
    }
    expect(storedTestIdentity({ file: null, title: 'logs in' })).toBe(' › logs in');
    expect(storedTestIdentity({ title: 'x [y]' })).toBe(' › x \\[y]');
  });
});

describe('testIdentity', () => {
  it('keeps one test in two Playwright projects apart', () => {
    const chromium = testIdentity({ file: 'a.spec.ts', title: 'logs in', project: 'chromium' });
    const webkit = testIdentity({ file: 'a.spec.ts', title: 'logs in', project: 'webkit' });
    expect(chromium).not.toBe(webkit);
    expect(webkit).toBe('a.spec.ts › logs in [webkit]');
  });

  it('keeps one title in two describe blocks apart', () => {
    const guest = testIdentity({ file: 'a.spec.ts', describePath: ['guest'], title: 'checks out' });
    const member = testIdentity({
      file: 'a.spec.ts',
      describePath: ['member'],
      title: 'checks out',
    });
    expect(guest).not.toBe(member);
    expect(member).toBe('a.spec.ts › member › checks out');
  });

  it('is the legacy `file › title` key when there is no describe path or project', () => {
    // The backfill writes exactly this for every row recorded before the identity existed,
    // so a test's history does not split in two at the migration.
    expect(testIdentity({ file: 'a.spec.ts', title: 'logs in' })).toBe('a.spec.ts › logs in');
    expect(testIdentity({ file: null, title: 'logs in' })).toBe(' › logs in');
  });

  it('cannot be forged by a title that contains the separators', () => {
    // Without escaping, describe `a › b` + title `c` and describe `a` + title `b › c` are one
    // test, and a title ending in ` [webkit]` is the webkit project.
    expect(testIdentity({ file: 'f', describePath: ['a › b'], title: 'c' })).not.toBe(
      testIdentity({ file: 'f', describePath: ['a'], title: 'b › c' }),
    );
    expect(testIdentity({ file: 'f', title: 'x [webkit]' })).not.toBe(
      testIdentity({ file: 'f', title: 'x', project: 'webkit' }),
    );
    expect(testRowKey(testIdentity({ file: 'f', title: 'x {2}' }), 1)).not.toBe(
      testRowKey(testIdentity({ file: 'f', title: 'x' }), 2),
    );
  });

  it('gives a repeated test one identity and distinct row keys', () => {
    const identity = testIdentity({ file: 'f', title: 't', project: 'chromium' });
    expect(testRowKey(identity, 1)).toBe(identity);
    expect(testRowKey(identity, 2)).toBe('f › t [chromium] {2}');
  });

  it('treats an empty project and an empty describe path as absent', () => {
    expect(testIdentity({ file: 'f', title: 't', project: '', describePath: [] })).toBe('f › t');
    expect(testIdentity({ file: 'f', title: 't', describePath: ['', 'd'] })).toBe('f › d › t');
  });
});

describe('parseTestIdentity', () => {
  /**
   * The inverse reading, which is what an identity is for: a stored string has to become
   * the four parts again without splitting on an escaped ` › ` or mistaking an escaped
   * ` [p]` for a project. The mutation run on 2026-12-16 found the function exported and
   * never called by a test, so every branch in it survived.
   */
  it('round-trips a file, a describe path, a title and a project', () => {
    const parts = {
      file: 'tests/a.spec.ts',
      describePath: ['guest', 'checkout'],
      title: 'pays',
      project: 'webkit',
    };
    expect(parseTestIdentity(testIdentity(parts))).toEqual(parts);
  });

  it('round-trips separators and brackets that were escaped', () => {
    const parts = {
      file: 'a › b.spec.ts',
      describePath: ['has [brackets] and \\ slashes'],
      title: 'a › b [webkit]',
      project: 'chromium',
    };
    expect(parseTestIdentity(testIdentity(parts))).toEqual(parts);
  });

  it('reads a project as the trailing bracket, and an identity without one as no project', () => {
    expect(parseTestIdentity('f › a › t [project]')).toEqual({
      file: 'f',
      describePath: ['a'],
      title: 't',
      project: 'project',
    });
    expect(parseTestIdentity('f › t')).toEqual({
      file: 'f',
      describePath: [],
      title: 't',
      project: '',
    });
  });

  it('refuses a value it did not write', () => {
    expect(parseTestIdentity('no separator')).toBeUndefined();
    expect(parseTestIdentity('f › ')).toBeUndefined();
    expect(parseTestIdentity('')).toBeUndefined();
  });

  it('keeps a bracket that is not preceded by a space as part of the title', () => {
    expect(parseTestIdentity('f › t [not a project')).toEqual({
      file: 'f',
      describePath: [],
      title: 't [not a project',
      project: '',
    });
  });
});
