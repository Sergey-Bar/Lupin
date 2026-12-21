import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { projects, workspaces } from './dashboard.js';

/**
 * Evidence collaboration tables (E1 visual review, E3 share links).
 *
 * Visual reviews hold the current state of one snapshot comparison and an append-only
 * decision row; an approval promotes the actual artifact to the baseline for that
 * project/branch/test identity. Share links store only a hash of the signed token, the
 * expiry and the redaction profile; opening one is audited and returns a redacted
 * snapshot.
 */
export const visualReviews = pgTable(
  'visual_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    branch: text('branch').notNull(),
    testIdentity: text('test_identity').notNull(),
    title: text('title'),
    baselineArtifactId: uuid('baseline_artifact_id'),
    actualArtifactId: uuid('actual_artifact_id'),
    diffArtifactId: uuid('diff_artifact_id'),
    status: text('status').notNull().default('pending'),
    reason: text('reason'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: text('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (table) => [
    index('visual_reviews_workspace_project_branch_idx').on(
      table.workspaceId,
      table.projectId,
      table.branch,
    ),
    index('visual_reviews_workspace_status_idx').on(table.workspaceId, table.status),
    check(
      'visual_reviews_status_check',
      sql`${table.status} in ('pending', 'approved', 'rejected')`,
    ),
  ],
);

export const visualReviewDecisions = pgTable(
  'visual_review_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => visualReviews.id, { onDelete: 'cascade' }),
    decision: text('decision').notNull(),
    reason: text('reason').notNull(),
    decidedBy: text('decided_by').notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('visual_review_decisions_workspace_review_idx').on(
      table.workspaceId,
      table.reviewId,
      table.decidedAt,
    ),
    check(
      'visual_review_decisions_decision_check',
      sql`${table.decision} in ('approved', 'rejected')`,
    ),
  ],
);

export const shareLinks = pgTable(
  'share_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'restrict' }),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    redactionProfile: text('redaction_profile').notNull().default('standard'),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull().default({}),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastAccessedAt: timestamp('last_accessed_at', { withTimezone: true }),
    accessCount: integer('access_count').notNull().default(0),
  },
  (table) => [
    uniqueIndex('share_links_token_hash_unique').on(table.tokenHash),
    index('share_links_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('share_links_workspace_resource_idx').on(
      table.workspaceId,
      table.resourceType,
      table.resourceId,
    ),
    check('share_links_resource_type_check', sql`${table.resourceType} in ('dashboard', 'report')`),
    check(
      'share_links_redaction_profile_check',
      sql`${table.redactionProfile} in ('standard', 'strict', 'none')`,
    ),
    check('share_links_access_count_check', sql`${table.accessCount} >= 0`),
  ],
);
