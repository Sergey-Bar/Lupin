import { focusOf, focusSentence } from './focus.js';
import type { AttentionItem } from './attention.js';

const item = (id: string, at = '2026-11-09T08:00:00.000Z'): AttentionItem => ({
  id,
  severity: 'bad',
  title: id,
  detail: 'on main',
  action: { label: 'Open run', to: `/dashboard/runs/${id}` },
  at,
});

describe('focusOf', () => {
  it('puts exactly one thing first, two at most next, and only counts the rest', () => {
    const focus = focusOf([item('a'), item('b'), item('c'), item('d'), item('e')]);
    expect(focus.first?.id).toBe('a');
    expect(focus.next.map((entry) => entry.id)).toEqual(['b', 'c']);
    expect(focus.hidden.map((entry) => entry.id)).toEqual(['d', 'e']);
  });

  it('has nothing first when nothing needs you', () => {
    expect(focusOf([])).toEqual({ first: undefined, next: [], hidden: [] });
  });
});

describe('focusSentence', () => {
  it('is calm and specific, and never a wall of numbers', () => {
    expect(focusSentence(0)).toBe('Nothing needs you. Go build something.');
    expect(focusSentence(1)).toBe('One thing needs you.');
    expect(focusSentence(4)).toBe('One thing first, then three more.');
    // What is new is the card's own "new" mark; the sentence does not count it a second time.
    expect(focusSentence(4)).toBe('One thing first, then three more.');
    expect(focusSentence(2)).toBe('One thing first, then one more.');
  });
});
