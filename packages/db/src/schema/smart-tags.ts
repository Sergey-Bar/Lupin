import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { workspaces } from './dashboard.js';

/**
 * Smart-tag rule overrides (QA OS W3).
 *
 * The five defaults live in `@lupin/reporting` (`smart-tags.ts`); this table stores only what
 * a workspace changed — a disabled rule or a threshold. Absence means the default, so a new
 * workspace needs no seed rows and a default changed in code reaches everyone who never
 * overrode it. Unique on `(workspace_id, tag)` makes an update one row, and both indexes lead
 * with `workspace_id` because the tenant is the only read boundary.
 */
export const smartTagRules = pgTable(
  'smart_tag_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    /** One of the five case names in the contract: `flaky`, `new-failure`, … */
    tag: text('tag').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    thresholds: jsonb('thresholds').$type<Record<string, number>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('smart_tag_rules_workspace_tag_idx').on(table.workspaceId, table.tag),
    index('smart_tag_rules_workspace_idx').on(table.workspaceId),
  ],
);
