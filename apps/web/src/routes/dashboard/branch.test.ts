/// <reference types="vitest/globals" />
import { describe, expect, it } from 'vitest';
import { Route } from './branch.js';

/**
 * The route's one decision: a `commit` query is kept only when it is a SHA. Anything else is
 * dropped, so the page asks for a commit instead of sending an empty one to the API.
 */
describe('the branch route search', () => {
  const validate = Route.options.validateSearch as (search: Record<string, unknown>) => {
    commit?: string;
  };

  it('keeps a SHA and drops anything else', () => {
    expect(validate({ commit: 'a'.repeat(40) })).toEqual({ commit: 'a'.repeat(40) });
    expect(validate({ commit: 'nope' })).toEqual({});
    expect(validate({})).toEqual({});
    expect(validate({ commit: 7 })).toEqual({});
  });
});
