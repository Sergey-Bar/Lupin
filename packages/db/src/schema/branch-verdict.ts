import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { projects, workspaces } from './dashboard.js';

/** One changed file as the CLI sent it. Structurally the contract's `BranchVerdictChangedFile`. */
export interface BranchVerdictChangedFileRow {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  addedLines?: number[];
}

export type BranchVerdictInputSource = 'action' | 'cli' | 'page';

/**
 * The inputs to a branch verdict, and nothing derived from them.
 *
 * **The verdict is not a column.** It is computed from the fixed evidence — the gate, the
 * head's runs, the commit's coverage map — every time it is read, the way a campaign derives
 * its verdict from its child runs. Storing an answer would let it disagree with the evidence
 * it points at, and would freeze a policy that has since changed.
 *
 * The row is the snapshot the caller supplied and cannot be re-read: the changed files and
 * base. Everything else is looked up by `(project_id, branch, commit)`.
 */
export const branchVerdictInputs = pgTable(
  'branch_verdict_inputs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // The tenancy boundary (0028/MNT-17): an input belongs to exactly one workspace.
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    branch: text('branch').notNull(),
    commit: text('commit').notNull(),
    base: text('base'),
    changedFiles: jsonb('changed_files')
      .$type<BranchVerdictChangedFileRow[]>()
      .notNull()
      .default([]),
    source: text('source', { enum: ['action', 'cli', 'page'] })
      .$type<BranchVerdictInputSource>()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('branch_verdict_inputs_project_branch_commit_idx').on(
      table.projectId,
      table.branch,
      table.commit,
    ),
    index('branch_verdict_inputs_workspace_idx').on(table.workspaceId, table.createdAt),
    index('branch_verdict_inputs_project_updated_idx').on(table.projectId, table.updatedAt),
    check('branch_verdict_inputs_source_check', sql`${table.source} IN ('action', 'cli', 'page')`),
  ],
);
