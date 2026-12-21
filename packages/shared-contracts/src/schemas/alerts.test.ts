import { describe, expect, it } from 'vitest';
import { AlertRuleBodySchema, AlertRulePatchSchema } from './alerts.js';

describe('alert rule schemas', () => {
  it('fills creation defaults for a new rule', () => {
    const parsed = AlertRuleBodySchema.parse({
      projectId: '00000000-0000-4000-8000-000000000001',
      name: 'Score drop',
      comparator: 'below',
      threshold: 70,
    });
    expect(parsed.window).toBe('7d');
    expect(parsed.enabled).toBe(true);
  });

  it('a patch carries only the fields it names', () => {
    const parsed = AlertRulePatchSchema.parse({ enabled: false });
    expect(parsed).toEqual({ enabled: false });
    expect('window' in parsed).toBe(false);
    expect('threshold' in parsed).toBe(false);
  });
});
