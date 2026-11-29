import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_EVERYTHING_SUITES,
  CAMPAIGN_PRESET_SUITES,
  CAMPAIGN_TEST_SUITES,
  CampaignSchema,
  CampaignSuiteSchema,
  StartCampaignBodySchema,
  campaignSuiteFor,
} from './campaign.js';
import { QualityReportSchema } from './quality-report.js';

const planItem = {
  suite: 'unit',
  commandId: 'node.test',
  argv: ['pnpm', 'test'],
  category: 'unit',
  evidence: 'package.json:1',
} as const;

describe('the campaign contract', () => {
  it('keeps the tests preset a prefix of everything, in the published order', () => {
    expect(CAMPAIGN_PRESET_SUITES.tests).toBe(CAMPAIGN_TEST_SUITES);
    expect(CAMPAIGN_PRESET_SUITES.everything).toBe(CAMPAIGN_EVERYTHING_SUITES);
    expect(CAMPAIGN_EVERYTHING_SUITES.slice(0, CAMPAIGN_TEST_SUITES.length)).toEqual([
      ...CAMPAIGN_TEST_SUITES,
    ]);
    for (const suite of CAMPAIGN_EVERYTHING_SUITES) {
      expect(CampaignSuiteSchema.safeParse(suite).success, suite).toBe(true);
    }
  });

  it('classifies a command by the words it declares, for every suite', () => {
    const cases: ReadonlyArray<readonly [string, string[]]> = [
      ['unit', ['pnpm', 'vitest', 'run']],
      ['integration', ['pytest', 'tests/integration']],
      ['contract', ['pnpm', 'test:contract']],
      ['e2e', ['playwright', 'test']],
      ['api', ['newman', 'run', 'api.json']],
      ['visual', ['percy', 'exec']],
      ['mutation', ['stryker', 'run']],
      ['mobile', ['detox', 'test']],
      ['coverage', ['nyc', 'report']],
      ['static-analysis', ['eslint', '.']],
      ['types', ['tsc', '--noEmit']],
      ['formatting', ['prettier', '--check', '.']],
      ['build', ['turbo', 'run', 'build']],
      ['database', ['drizzle-kit', 'check']],
      ['security', ['semgrep', 'scan']],
      ['performance', ['k6', 'run', 'load.js']],
      ['accessibility', ['axe', 'https://example.test']],
    ];
    for (const [suite, argv] of cases) {
      expect(campaignSuiteFor({ id: `script:${suite}`, argv, category: 'unit' }), suite).toBe(
        suite,
      );
    }
  });

  it('falls back to the score category, and to unit when neither names a suite', () => {
    expect(campaignSuiteFor({ id: 'a', argv: ['run'], category: 'performance' })).toBe(
      'performance',
    );
    expect(campaignSuiteFor({ id: 'a', argv: ['run'], category: 'security' })).toBe('security');
    expect(campaignSuiteFor({ id: 'a', argv: ['run'], category: 'e2e' })).toBe('e2e');
    expect(campaignSuiteFor({ id: 'a', argv: ['run'], category: 'integration' })).toBe(
      'integration',
    );
    expect(campaignSuiteFor({ id: 'a', argv: ['run'], category: 'unit' })).toBe('unit');
  });

  it('accepts a preset with or without an ordered command list, and refuses an empty one', () => {
    expect(StartCampaignBodySchema.safeParse({ preset: 'tests' }).success).toBe(true);
    expect(
      StartCampaignBodySchema.safeParse({ preset: 'everything', commandIds: ['a'] }).success,
    ).toBe(true);
    expect(StartCampaignBodySchema.safeParse({ preset: 'tests', commandIds: [] }).success).toBe(
      false,
    );
    expect(StartCampaignBodySchema.safeParse({ preset: 'some' }).success).toBe(false);
    expect(
      StartCampaignBodySchema.safeParse({
        preset: 'tests',
        commandIds: Array.from({ length: 201 }, (_, index) => `c-${String(index)}`),
      }).success,
    ).toBe(false);
  });

  it('parses a campaign, and refuses one that planned nothing', () => {
    const campaign = {
      id: 'c1',
      projectId: 'p1',
      preset: 'tests',
      planned: [planItem],
      children: [],
      verdict: 'unknown',
      reason: null,
      startedAt: '2026-11-28T08:00:00.000Z',
      finishedAt: null,
      window: 'campaign',
      dataAge: null,
    };
    expect(CampaignSchema.safeParse(campaign).success).toBe(true);
    expect(CampaignSchema.safeParse({ ...campaign, planned: [] }).success).toBe(false);
    expect(CampaignSchema.safeParse({ ...campaign, verdict: 'maybe' }).success).toBe(false);
  });
});

describe('the Quality & Health report contract', () => {
  it('accepts a measured figure and a not-measured one, and refuses a bad value', () => {
    const report = {
      schemaVersion: '1',
      scope: 'install',
      projectId: null,
      generatedAt: '2026-11-28T08:00:00.000Z',
      metrics: [
        {
          section: 'verdict',
          metric: 'score',
          value: 42,
          unit: 'score',
          window: '7d',
          source: '/api/v1/report',
          observedAt: null,
          measured: true,
        },
        {
          section: 'tests',
          metric: 'pass_rate',
          value: null,
          unit: 'percent',
          window: '7d',
          source: '/api/v1/report',
          observedAt: null,
          measured: false,
        },
        {
          section: 'verdict',
          metric: 'word',
          value: 'bad',
          unit: '',
          window: '7d',
          source: '/api/v1/report',
          observedAt: null,
          measured: true,
        },
      ],
    };
    expect(QualityReportSchema.safeParse(report).success).toBe(true);
    const [first] = report.metrics;
    expect(
      QualityReportSchema.safeParse({
        ...report,
        metrics: [{ ...first, value: { not: 'a value' } }],
      }).success,
    ).toBe(false);
    expect(
      QualityReportSchema.safeParse({ ...report, metrics: [{ ...first, section: 'nope' }] })
        .success,
    ).toBe(false);
    expect(QualityReportSchema.safeParse({ ...report, schemaVersion: '2' }).success).toBe(false);
  });
});
