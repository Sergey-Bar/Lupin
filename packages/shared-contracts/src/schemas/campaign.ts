import { z } from 'zod/v4';

/**
 * A campaign is "run everything", asked once and answered once.
 *
 * The repository already declares what to run: a project scan produces `RunCommand`s, each
 * with its evidence. A campaign does not invent a command, an argv or a working directory.
 * It takes the scanned commands, puts them in the published suite order, and records one
 * child per command. The verdict is derived from those children and never stored, so a run's
 * status has one authority (`apps/api` reads it).
 */

export const CAMPAIGN_PRESETS = ['tests', 'everything'] as const;
export const CampaignPresetSchema = z.enum(CAMPAIGN_PRESETS);
export type CampaignPreset = z.infer<typeof CampaignPresetSchema>;

/**
 * The published suite order. `tests` is the fast feedback loop; `everything` adds the gates
 * a release wait is worth. This is the one authority for the order: the API plans with it,
 * the confirm dialog lists it, and the detail page renders it.
 */
export const CAMPAIGN_TEST_SUITES = [
  'unit',
  'integration',
  'contract',
  'e2e',
  'api',
  'visual',
  'mutation',
  'mobile',
] as const;

export const CAMPAIGN_EVERYTHING_SUITES = [
  ...CAMPAIGN_TEST_SUITES,
  'coverage',
  'static-analysis',
  'types',
  'formatting',
  'build',
  'database',
  'security',
  'performance',
  'accessibility',
] as const;

export const CampaignSuiteSchema = z.enum(CAMPAIGN_EVERYTHING_SUITES);
export type CampaignSuite = z.infer<typeof CampaignSuiteSchema>;

export const CAMPAIGN_PRESET_SUITES: Readonly<Record<CampaignPreset, readonly CampaignSuite[]>> = {
  tests: CAMPAIGN_TEST_SUITES,
  everything: CAMPAIGN_EVERYTHING_SUITES,
};

/**
 * The suite a scanned command belongs to.
 *
 * Read from the command's own words — its id, its argv and the manifest line that evidence
 * names — never from a list a caller supplies. A command whose words name no suite keeps the
 * score category it already declares, so a campaign never drops a command because a
 * classifier did not recognise it.
 */
export function campaignSuiteFor(command: {
  readonly id: string;
  readonly argv: readonly string[];
  readonly category: string;
}): CampaignSuite {
  const words = [command.id, ...command.argv].join(' ').toLowerCase();
  const named: ReadonlyArray<readonly [CampaignSuite, RegExp]> = [
    ['accessibility', /\b(a11y|axe|accessibility)\b/u],
    // Before static-analysis: semgrep is both, and a campaign confirms it under Security
    // where an operator looks for it.
    ['security', /\b(security|zap|audit|sast|dast|semgrep)\b/u],
    ['static-analysis', /\b(lint|eslint|jscpd|static)\b/u],
    ['types', /\b(typecheck|tsc|types?)\b/u],
    ['formatting', /\b(prettier|format)\b/u],
    ['coverage', /\b(coverage|lcov|nyc|c8)\b/u],
    ['database', /\b(database|drizzle|migrate|migration|prisma|db:check)\b/u],
    ['build', /\b(build|turbo|make|compile)\b/u],
    ['mutation', /\b(stryker|mutation)\b/u],
    ['visual', /\b(visual|screenshot|snapshot|percy|playwright.*visual)\b/u],
    ['performance', /\b(k6|load|perf|performance|lighthouse)\b/u],
    ['contract', /\b(contract|pact|schema)\b/u],
    ['integration', /\b(integration|pglite|db:test)\b/u],
    ['mobile', /\b(mobile|android|ios|appium|detox)\b/u],
    ['api', /\b(api|http|supertest|newman|openapi)\b/u],
    ['e2e', /\b(e2e|end-to-end|playwright|cypress)\b/u],
    ['unit', /\b(unit|vitest|jest|test)\b/u],
  ];
  for (const [suite, pattern] of named) if (pattern.test(words)) return suite;
  /** The score category, when the command's words named no suite. */
  const fallbacks: Readonly<Record<string, CampaignSuite>> = {
    performance: 'performance',
    security: 'security',
    e2e: 'e2e',
    integration: 'integration',
  };
  return fallbacks[command.category] ?? 'unit';
}

/** One scanned command, placed in the plan. */
export const CampaignPlanItemSchema = z.object({
  suite: CampaignSuiteSchema,
  commandId: z.string().min(1),
  /** The argv exactly as the scan published it. Tokens, never a command line. */
  argv: z.array(z.string().min(1)).min(1),
  category: z.string().min(1),
  evidence: z.string().min(1),
});
export type CampaignPlanItem = z.infer<typeof CampaignPlanItemSchema>;

export const CampaignVerdictSchema = z.enum(['passed', 'failed', 'unknown', 'running']);
export type CampaignVerdict = z.infer<typeof CampaignVerdictSchema>;

/** One planned command's run, as the campaign sees it. */
export const CampaignChildSchema = z.object({
  commandId: z.string().min(1),
  suite: CampaignSuiteSchema,
  runId: z.string().nullable(),
  status: z.string().nullable(),
  verdict: CampaignVerdictSchema.nullable(),
});
export type CampaignChild = z.infer<typeof CampaignChildSchema>;

export const CampaignSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  preset: CampaignPresetSchema,
  planned: z.array(CampaignPlanItemSchema).min(1),
  children: z.array(CampaignChildSchema),
  verdict: CampaignVerdictSchema,
  reason: z.string().nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  window: z.string(),
  dataAge: z.string().nullable(),
});
export type Campaign = z.infer<typeof CampaignSchema>;

/**
 * The start request.
 *
 * `commandIds` is an ordered override, and it is validated against the scan rather than
 * trusted: it can only narrow or reorder commands the repository declared. It is never an
 * argv, so nothing here can carry a command line.
 */
export const StartCampaignBodySchema = z.object({
  preset: CampaignPresetSchema,
  // A campaign is a confirmed plan, not a batch API; the API applies the same cap.
  commandIds: z.array(z.string().min(1)).min(1).max(200).optional(),
});
export type StartCampaignBody = z.infer<typeof StartCampaignBodySchema>;

/**
 * What a preset would run *before* it runs, from the same planner the start route uses.
 *
 * The confirmation dialog renders this rather than rebuilding the plan from a different
 * source; the operator sees the commands, argv and order the server will execute.
 */
export const CampaignPlanPreviewSchema = z.object({
  preset: CampaignPresetSchema,
  planned: z.array(CampaignPlanItemSchema),
});
export type CampaignPlanPreview = z.infer<typeof CampaignPlanPreviewSchema>;

export const CampaignPageSchema = z.object({
  campaigns: z.array(CampaignSchema),
  /** Absent on the last page. */
  nextCursor: z.string().nullable(),
});
export type CampaignPage = z.infer<typeof CampaignPageSchema>;
