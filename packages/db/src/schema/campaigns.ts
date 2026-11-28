import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { projects, workspaces } from './dashboard.js';

/**
 * The stored shape of one planned command. Structurally the contract's `CampaignPlanItem`;
 * `@lupin/db` does not depend on `@lupin/shared-contracts`, and a runtime dependency for one
 * type would be the wrong direction. The route parses the contract before writing, so the two
 * cannot drift without a test failing.
 */
export interface CampaignPlanItemRow {
  suite: string;
  commandId: string;
  argv: string[];
  category: string;
  evidence: string;
}

export type CampaignPresetRow = 'tests' | 'everything';

/**
 * One "run everything" request, and the commands it planned to run.
 *
 * **The verdict is not a column.** It is derived from the runs the campaign started
 * (`packages/reporting/src/campaign.ts`), so a campaign can never disagree with a child
 * run and a failed suite cannot be left under a passed campaign by a missed write.
 *
 * `plan` is the snapshot the person confirmed: the ordered commands, each with its argv.
 * `command_ids` is the same order reduced to ids, which is what a retry compares against.
 * Both are written in one statement, by one function, so they cannot describe two plans.
 */
export const runCampaigns = pgTable(
  'run_campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // The tenancy boundary (0028/MNT-17): a campaign belongs to exactly one workspace.
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    preset: text('preset', { enum: ['tests', 'everything'] })
      .$type<CampaignPresetRow>()
      .notNull(),
    /** The ordered commands, each with the argv the scan published. */
    plan: jsonb('plan').$type<CampaignPlanItemRow[]>().notNull().default([]),
    /** The plan's command ids, in the same order. */
    commandIds: jsonb('command_ids').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [
    index('run_campaigns_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('run_campaigns_project_created_idx').on(table.projectId, table.createdAt),
  ],
);
