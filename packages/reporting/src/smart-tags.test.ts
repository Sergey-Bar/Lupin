import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SMART_TAG_RULES,
  evaluateSmartTags,
  type SmartTagObservation,
  type SmartTagRules,
} from './smart-tags.js';

/**
 * The W3 acceptance fixture: two tests prove new, flaky, always-failing and slow.
 *
 * Test `checkout` alternates outcome and then passes on retry, and its last run is ten
 * minutes — flaky and slow. Test `search` passed in the baseline and has failed every run
 * since — new failure and always failing. The rules are pure and the same observations with
 * a different rule table must produce different tags, which is what makes them configurable
 * rather than prose.
 */
const at = (day: number): string => `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`;

const observation = (
  testId: string,
  day: number,
  status: SmartTagObservation['status'],
  durationMs: number | null = 1000,
): SmartTagObservation => ({
  testId,
  title: `${testId} title`,
  occurredAt: at(day),
  status,
  durationMs,
});

const CURRENT: SmartTagObservation[] = [
  observation('checkout', 3, 'passed'),
  observation('checkout', 4, 'failed'),
  observation('checkout', 5, 'passed'),
  observation('checkout', 6, 'flaky', 600_000),
  observation('search', 3, 'failed'),
  observation('search', 4, 'failed'),
  observation('search', 5, 'failed', 2000),
];

const BASELINE: SmartTagObservation[] = [
  observation('checkout', 1, 'passed'),
  observation('checkout', 2, 'failed'),
  observation('search', 1, 'passed'),
  observation('search', 2, 'passed'),
];

const evaluate = (rules: SmartTagRules = DEFAULT_SMART_TAG_RULES) =>
  evaluateSmartTags({ current: CURRENT, baseline: BASELINE, rules });

const tagsOf = (testId: string, rules?: SmartTagRules): string[] =>
  evaluate(rules)
    .find((test) => test.testId === testId)
    ?.tags.map((tag) => tag.tag)
    .sort() ?? [];

describe('smart tags', () => {
  it('proves flaky and slow on one test and new failure and always failing on another', () => {
    expect(tagsOf('checkout')).toEqual(['flaky', 'slow']);
    expect(tagsOf('search')).toEqual(['always-failing', 'new-failure']);
  });

  it('gives each tag a reason and the moment it began', () => {
    const checkout = evaluate().find((test) => test.testId === 'checkout');
    const flaky = checkout?.tags.find((tag) => tag.tag === 'flaky');
    expect(flaky?.reason).toMatch(/flip|retry/iu);
    // The first flip is day 4 (passed then failed); day 3 is only the observation before it.
    expect(flaky?.since).toBe(at(4));
    const slow = checkout?.tags.find((tag) => tag.tag === 'slow');
    expect(slow?.reason).toContain('600');
  });

  it('does not call a test flaky from its own baseline before the window', () => {
    // `checkout` flipped in the baseline too, but the tag counts the current window; a rule
    // that counted all history would tag every test that ever retried once.
    const onlyCurrent = evaluateSmartTags({
      current: [observation('checkout', 3, 'passed'), observation('checkout', 4, 'passed')],
      baseline: BASELINE,
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(onlyCurrent).toEqual([]);
  });

  it('honours a disabled rule and a raised threshold', () => {
    const disabled: SmartTagRules = {
      ...DEFAULT_SMART_TAG_RULES,
      flaky: { ...DEFAULT_SMART_TAG_RULES.flaky, enabled: false },
    };
    expect(tagsOf('checkout', disabled)).toEqual(['slow']);

    const raised: SmartTagRules = {
      ...DEFAULT_SMART_TAG_RULES,
      'always-failing': {
        ...DEFAULT_SMART_TAG_RULES['always-failing'],
        thresholds: { minRuns: 5 },
      },
    };
    expect(tagsOf('search', raised)).not.toContain('always-failing');
  });

  it('marks a test slow only above the configured seconds', () => {
    const strict: SmartTagRules = {
      ...DEFAULT_SMART_TAG_RULES,
      slow: { ...DEFAULT_SMART_TAG_RULES.slow, thresholds: { minSeconds: 900 } },
    };
    expect(tagsOf('checkout', strict)).not.toContain('slow');
  });

  it('flags a duration regression against the test own baseline median', () => {
    const anomaly = evaluateSmartTags({
      current: [observation('checkout', 4, 'passed', 12_000)],
      baseline: [
        observation('checkout', 1, 'passed', 1000),
        observation('checkout', 2, 'passed', 1000),
        observation('checkout', 3, 'passed', 1000),
      ],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(anomaly[0]?.tags.map((tag) => tag.tag)).toContain('performance-anomaly');
  });

  it('returns nothing for a quiet window rather than an empty tag list per test', () => {
    const quiet = evaluateSmartTags({
      current: [observation('checkout', 3, 'passed'), observation('checkout', 4, 'passed')],
      baseline: [],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(quiet).toEqual([]);
  });
});

describe('smart tag defaults and edge observations', () => {
  const bare = (
    testId: string,
    day: number,
    status: SmartTagObservation['status'],
    durationMs: number | null = 1000,
  ): SmartTagObservation => ({ testId, occurredAt: at(day), status, durationMs });
  const noRules = (current: SmartTagObservation[], baseline: SmartTagObservation[] = []) =>
    evaluateSmartTags({ current, baseline });

  it('uses the code defaults when no rule table or baseline is supplied', () => {
    const tagged = noRules([
      bare('x', 1, 'failed'),
      bare('x', 2, 'failed'),
      bare('x', 3, 'failed'),
    ]);
    expect(tagged[0]?.tags.map((tag) => tag.tag)).toEqual(['new-failure', 'always-failing']);
    expect(tagged[0]?.title).toBe('x');
  });

  it('does not tag a test whose observations were all skipped or blocked', () => {
    expect(noRules([bare('x', 1, 'skipped'), bare('x', 2, 'blocked')])).toEqual([]);
  });

  it('keeps the last title the observations carried', () => {
    const tagged = noRules([
      { testId: 'x', title: 'first', status: 'failed', durationMs: 1, occurredAt: at(1) },
      { testId: 'x', title: 'last', status: 'failed', durationMs: 1, occurredAt: at(2) },
      { testId: 'x', status: 'failed', durationMs: 1, occurredAt: at(3) },
    ]);
    expect(tagged[0]?.title).toBe('last');
  });

  it('falls back to the default thresholds an override leaves out', () => {
    const rule = (thresholds: Record<string, number>): SmartTagRules => ({
      ...DEFAULT_SMART_TAG_RULES,
      slow: { enabled: true, thresholds },
      flaky: { enabled: true, thresholds },
      'always-failing': { enabled: true, thresholds },
      'performance-anomaly': { enabled: true, thresholds },
    });
    const slow = evaluateSmartTags({
      current: [bare('x', 1, 'passed', 600_000)],
      rules: rule({}),
    });
    expect(slow[0]?.tags.map((tag) => tag.tag)).toContain('slow');

    const flaky = evaluateSmartTags({
      current: [bare('x', 1, 'passed'), bare('x', 2, 'failed')],
      rules: rule({}),
    });
    expect(flaky[0]?.tags.map((tag) => tag.tag)).toContain('flaky');
  });

  it('does not call a duration regression without three baseline durations', () => {
    const tagged = evaluateSmartTags({
      current: [bare('x', 4, 'passed', 9000)],
      baseline: [bare('x', 1, 'passed', 1000), bare('x', 2, 'passed', 1000)],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(tagged).toEqual([]);
  });

  it('does not call a regression against a zero median', () => {
    const tagged = evaluateSmartTags({
      current: [bare('x', 4, 'passed', 9000)],
      baseline: [bare('x', 1, 'passed', 0), bare('x', 2, 'passed', 0), bare('x', 3, 'passed', 0)],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(tagged.some((test) => test.tags.some((tag) => tag.tag === 'performance-anomaly'))).toBe(
      false,
    );
  });

  it('does not tag a slow test with no duration at all', () => {
    const tagged = noRules([bare('x', 1, 'failed', null)]);
    expect(tagged[0]?.tags.some((tag) => tag.tag === 'slow')).toBe(false);
  });

  it('does not flag an anomaly when the baseline median is zero or the run is not slower', () => {
    const zeroBaseline = evaluateSmartTags({
      current: [bare('x', 4, 'passed', 9000)],
      baseline: [bare('x', 1, 'passed', 0), bare('x', 2, 'passed', 0)],
      rules: {
        ...DEFAULT_SMART_TAG_RULES,
        'performance-anomaly': { enabled: true, thresholds: { minRuns: 0 } },
      },
    });
    expect(
      zeroBaseline.some((test) => test.tags.some((tag) => tag.tag === 'performance-anomaly')),
    ).toBe(false);
    const notSlower = evaluateSmartTags({
      current: [bare('x', 4, 'passed', 1000)],
      baseline: [bare('x', 1, 'passed', 1000), bare('x', 2, 'passed', 1000)],
      rules: {
        ...DEFAULT_SMART_TAG_RULES,
        'performance-anomaly': { enabled: true, thresholds: { minRuns: 2, multiple: 2 } },
      },
    });
    expect(
      notSlower.some((test) => test.tags.some((tag) => tag.tag === 'performance-anomaly')),
    ).toBe(false);
  });
});

describe('smart tag phrasing and defaults', () => {
  const bare = (
    testId: string,
    day: number,
    status: SmartTagObservation['status'],
    durationMs?: number | null,
  ): SmartTagObservation => ({ testId, occurredAt: at(day), status, durationMs });

  it('says one flip rather than one flips', () => {
    const tagged = evaluateSmartTags({
      current: [bare('x', 1, 'passed'), bare('x', 2, 'failed')],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(tagged[0]?.tags.find((tag) => tag.tag === 'flaky')?.reason).toContain('1 outcome flip');
  });

  it('takes an even baseline median for the anomaly', () => {
    const tagged = evaluateSmartTags({
      current: [bare('x', 5, 'passed', 3200)],
      baseline: [
        bare('x', 1, 'passed', 1000),
        bare('x', 2, 'passed', 1000),
        bare('x', 3, 'passed', 2000),
        bare('x', 4, 'passed', 2000),
      ],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(tagged[0]?.tags.map((tag) => tag.tag)).toContain('performance-anomaly');
  });

  it('uses the default anomaly threshold when an override leaves it out', () => {
    const tagged = evaluateSmartTags({
      current: [bare('x', 4, 'passed', 2100)],
      baseline: [
        bare('x', 1, 'passed', 1000),
        bare('x', 2, 'passed', 1000),
        bare('x', 3, 'passed', 1000),
      ],
      rules: {
        ...DEFAULT_SMART_TAG_RULES,
        'performance-anomaly': { enabled: true, thresholds: {} },
      },
    });
    expect(tagged[0]?.tags.map((tag) => tag.tag)).toContain('performance-anomaly');
  });

  it('does not read a missing duration as slow or as a regression', () => {
    const tagged = evaluateSmartTags({
      current: [bare('x', 5, 'failed')],
      baseline: [
        bare('x', 1, 'passed', 1000),
        bare('x', 2, 'passed', 1000),
        bare('x', 3, 'passed', 1000),
      ],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(tagged[0]?.tags.map((tag) => tag.tag)).not.toContain('slow');
    expect(tagged[0]?.tags.map((tag) => tag.tag)).not.toContain('performance-anomaly');
  });
});

describe('smart tag plural phrasing', () => {
  const bare = (day: number, status: SmartTagObservation['status']): SmartTagObservation => ({
    testId: 'x',
    occurredAt: at(day),
    status,
    durationMs: 1000,
  });

  it('says one flip for a single retry marker', () => {
    const tagged = evaluateSmartTags({
      current: [bare(1, 'flaky')],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(tagged[0]?.tags.find((tag) => tag.tag === 'flaky')?.reason).toContain('1 flip)');
  });

  it('says flips when two outcomes flipped without a retry marker', () => {
    const tagged = evaluateSmartTags({
      current: [bare(1, 'passed'), bare(2, 'failed'), bare(3, 'passed')],
      rules: DEFAULT_SMART_TAG_RULES,
    });
    expect(tagged[0]?.tags.find((tag) => tag.tag === 'flaky')?.reason).toContain('2 outcome flips');
  });
});
