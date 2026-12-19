import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { workspaces } from './dashboard.js';

/**
 * Exhausted queue jobs and partitioned archival tables for the S4 data lifecycle.
 *
 * `dead_letter_jobs` parks a job after its attempts are exhausted so the queue can be
 * inspected and redriven without keeping the live queue hot. The five `*_archive`
 * tables are the archival side of retention: each is range-partitioned on `created_at`
 * in `0076_scale_lifecycle.sql`, and a default partition keeps an archive write from
 * failing before the first month partition is created.
 */
export const deadLetterJobs = pgTable(
  'dead_letter_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    jobId: uuid('job_id').notNull(),
    runId: uuid('run_id').notNull(),
    attempt: integer('attempt').notNull().default(1),
    priority: integer('priority').notNull().default(0),
    reason: text('reason').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    redrivenAt: timestamp('redriven_at', { withTimezone: true }),
    discardedAt: timestamp('discarded_at', { withTimezone: true }),
  },
  (table) => [
    index('dead_letter_jobs_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('dead_letter_jobs_workspace_run_idx').on(table.workspaceId, table.runId),
    check('dead_letter_jobs_attempt_check', sql`${table.attempt} >= 1`),
  ],
);

export const runsArchive = pgTable(
  'runs_archive',
  {
    id: uuid('id').notNull(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.createdAt] }),
    index('runs_archive_workspace_created_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const testsArchive = pgTable(
  'tests_archive',
  {
    id: uuid('id').notNull(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    runId: uuid('run_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.createdAt] }),
    index('tests_archive_workspace_run_created_idx').on(
      table.workspaceId,
      table.runId,
      table.createdAt,
    ),
  ],
);

export const runEventsArchive = pgTable(
  'run_events_archive',
  {
    eventId: text('event_id').notNull(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    runId: uuid('run_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.createdAt] }),
    index('run_events_archive_workspace_created_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const auditEventsArchive = pgTable(
  'audit_events_archive',
  {
    id: uuid('id').notNull(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.createdAt] }),
    index('audit_events_archive_workspace_created_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const artifactsArchive = pgTable(
  'artifacts_archive',
  {
    id: uuid('id').notNull(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    runId: uuid('run_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id, table.createdAt] }),
    index('artifacts_archive_workspace_created_idx').on(table.workspaceId, table.createdAt),
  ],
);
