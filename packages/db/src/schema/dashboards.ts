import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { projects, workspaces } from './dashboard.js';

/**
 * A saved dashboard (QA OS W6): a named list of widgets over the metric catalog.
 *
 * The widget configuration is one JSON document rather than a child table: a dashboard is
 * edited as a whole, the widgets have no identity outside it, and a child table would let a
 * half-written layout exist between two requests. `slug` is unique in the workspace so a
 * dashboard can be addressed by name and a YAML import cannot create a second copy.
 *
 * `workspace_id` is NOT NULL with a `restrict` key and the indexes lead with it, from the
 * first migration: a dashboard is a tenant's view of its own data.
 */
export const dashboards = pgTable(
  'dashboards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    /** `{ widgets: DashboardWidget[] }`, validated by the route before it reaches here. */
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({ widgets: [] }),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('dashboards_workspace_slug_idx').on(table.workspaceId, table.slug),
    index('dashboards_workspace_project_idx').on(table.workspaceId, table.projectId),
  ],
);
