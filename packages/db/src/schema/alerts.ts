import {
  boolean,
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { projects, workspaces } from './dashboard.js';

/**
 * Alert rules and their transition events (QA OS W6).
 *
 * A rule watches the Quality Index composite for one project. An **event** is a transition,
 * not a sample: the evaluator fires once when the value crosses the threshold and resolves
 * once when it crosses back. `dedup_key` is unique, so re-running the nightly job on the same
 * day inserts nothing; two runs cannot turn one crossing into two alerts.
 *
 * Both tables carry `workspace_id` NOT NULL with a `restrict` key and indexes leading with it.
 */
export const alertRules = pgTable(
  'alert_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** The reading watched. Today only the composite; the column keeps it named. */
    metric: text('metric').notNull().default('quality.composite'),
    comparator: text('comparator').notNull(),
    threshold: doublePrecision('threshold').notNull(),
    /** The window the reading was computed over, e.g. `7d`. */
    window: text('window').notNull().default('7d'),
    enabled: boolean('enabled').notNull().default(true),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('alert_rules_workspace_project_idx').on(table.workspaceId, table.projectId),
    uniqueIndex('alert_rules_workspace_project_name_idx').on(
      table.workspaceId,
      table.projectId,
      table.name,
    ),
  ],
);

export const alertEvents = pgTable(
  'alert_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    ruleId: uuid('rule_id')
      .notNull()
      .references(() => alertRules.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The value that triggered the event. */
    value: doublePrecision('value').notNull(),
    firedAt: timestamp('fired_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    /** Rule and UTC day; same-day re-runs cannot duplicate the crossing. */
    dedupKey: text('dedup_key').notNull(),
  },
  (table) => [
    uniqueIndex('alert_events_dedup_idx').on(table.dedupKey),
    index('alert_events_workspace_project_idx').on(
      table.workspaceId,
      table.projectId,
      table.firedAt,
    ),
  ],
);
