import {
  date,
  doublePrecision,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { projects, workspaces } from './dashboard.js';

/**
 * One Quality Index snapshot per workspace, project, day and window (W2).
 *
 * The nightly writer stores the whole computed `QualityIndex` in `index`, so a read does not
 * have to recompute six dimensions from five stores and a reader can see exactly what the
 * model said that day. `composite` and `confidence` are columns as well because the history
 * query sorts and charts them without parsing JSON.
 *
 * Hard-scoped from its first migration (`0071_quality_index_snapshots.sql`): `workspace_id`
 * NOT NULL, a `restrict` key onto `workspaces`, and both indexes lead with it. The unique
 * key includes `window` because a 7-day and a 30-day snapshot of the same day are different
 * measurements; an upsert on it makes a re-run of the nightly job idempotent.
 */
export const qualityIndexSnapshots = pgTable(
  'quality_index_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The UTC day the snapshot describes, `YYYY-MM-DD`. */
    day: date('day').notNull(),
    /** The window label the index was computed over (`7d`, `30d`, `release`). */
    windowKey: text('window_key').notNull(),
    /** The computed `QualityIndex`, verbatim. */
    index: jsonb('index').$type<Record<string, unknown>>().notNull(),
    composite: doublePrecision('composite'),
    confidence: doublePrecision('confidence').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('quality_index_snapshots_day_idx').on(
      table.workspaceId,
      table.projectId,
      table.day,
      table.windowKey,
    ),
    index('quality_index_snapshots_recent_idx').on(table.workspaceId, table.projectId, table.day),
  ],
);
