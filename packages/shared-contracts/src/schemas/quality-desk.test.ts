import { describe, expect, it } from 'vitest';
import { CaseHistoryViewSchema, TestCaseBodySchema, TestCasePatchSchema } from './quality-desk.js';

describe('Quality Desk case schemas', () => {
  it('applies a new case catalogue defaults on creation', () => {
    const parsed = TestCaseBodySchema.parse({ title: 'A case' });
    expect(parsed.steps).toEqual([]);
    expect(parsed.priority).toBe('medium');
    expect(parsed.type).toBe('functional');
    expect(parsed.status).toBe('draft');
    expect(parsed.tags).toEqual([]);
  });

  it('leaves omitted fields absent in a patch instead of writing defaults', () => {
    const parsed = TestCasePatchSchema.parse({ priority: 'high' });
    expect(parsed).toEqual({ priority: 'high' });
    expect('steps' in parsed).toBe(false);
    expect('status' in parsed).toBe(false);
  });

  it('requires each history view to name its changes', () => {
    const history = CaseHistoryViewSchema.parse({
      version: 2,
      changedBy: 'operator',
      changedAt: '2026-12-19T00:00:00.000Z',
      diff: [{ field: 'title', before: 'Old', after: 'New' }],
    });
    expect(history.diff).toEqual([{ field: 'title', before: 'Old', after: 'New' }]);
    expect(
      CaseHistoryViewSchema.safeParse({
        version: 2,
        changedBy: null,
        changedAt: '2026-12-19T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });
});
