# Quality Desk — six migrations collapsed into one `0070`

Status: implementation-ready. Scope: **database layer only** (Drizzle schema + one
migration + tenancy register + tests). API routes, UI, and the traceability report are
explicitly out of scope for this plan and land in follow-up work.

## 1. Goal

The W4 "Quality Desk" domain needs six logical migrations. None of the six has shipped
(the newest migration in the graph is `0069`), so there is no installed database carrying
half of them. They are therefore delivered as **one migration file, `0070_quality_desk`**,
created in one `drizzle-kit generate` run. Six unreleased additive migrations collapse
safely into one; this is not a rewrite of shipped history.

The six logical groups, in dependency order:

| Group | New tables |
| --- | --- |
| 1. Suites and cases | `test_suites`, `test_cases`, `test_case_history` |
| 2. Requirements and traceability | `requirements`, `requirement_links` |
| 3. Plans | `test_plans`, `test_plan_cases` |
| 4. Manual execution | `manual_runs`, `manual_results` |
| 5. Exploratory sessions | `exploratory_sessions` |
| 6. Manual ↔ automated identity | `case_automation_links` |

All eleven tables are **workspace-scoped**: `workspace_id text NOT NULL` with
`REFERENCES workspaces(id) ON DELETE RESTRICT` and an index that leads with
`workspace_id` (AGENTS.md, `docs/quality/tenancy-scope.json`, `0028`/`MNT-17`).
No `project_id` is introduced: manual QA is workspace-level, and automated linkage goes
through the existing per-workspace `tests.stable_id` (`testIdentity`), not a second
identity parser.

## 2. Decisions (fixed for this slice)

- **One module, one migration.** Add `packages/db/src/schema/quality-desk.ts` (all eleven
  tables), re-export it from `packages/db/src/schema/index.ts`. One generated migration.
- **Soft delete, append-only history.** `test_cases.deleted_at` is the soft delete.
  `test_case_history` is append-only with `UNIQUE(case_id, version)`; a case is never
  hard-deleted, so "delete a case, keep its history" holds.
- **Vocabularies live in `packages/db/src/schema/vocabularies.ts`** as `as const` arrays,
  mirroring the existing pattern, and every `text(..., { enum })` column gets a
  `check('<table>_<column>_check', … IN (…))` so `enum-source-constraints.test.ts` and
  `enum-constraints.test.ts` pass. The shared-contracts schema must mirror these arrays
  when the API lands (out of scope here; note it in the PR).
- **Attachments are references, not a second store.** `manual_results.attachments` is
  `jsonb NOT NULL DEFAULT '[]'` holding artifact ids from the existing artifact store.
- **Additive only.** `CREATE TABLE` / `CREATE INDEX` / `ADD CONSTRAINT` — no `DROP`, no
  rewrite. No row in `docs/quality/schema-migration-backlog.md` is required (that register
  is for destructive or rewriting statements only).

### Vocabularies

```
TEST_CASE_PRIORITIES = ['critical','high','medium','low']              // default 'medium'
TEST_CASE_TYPES      = ['functional','smoke','regression','performance',
                        'security','accessibility','usability','other'] // default 'functional'
TEST_CASE_STATUSES   = ['draft','active','deprecated','archived']       // default 'draft'
TEST_PLAN_STATUSES   = ['draft','active','completed','archived']        // default 'draft'
MANUAL_RUN_STATUSES  = ['in_progress','completed','abandoned']          // default 'in_progress'
MANUAL_RESULT_STATUSES = ['not_run','passed','failed','blocked','skipped'] // default 'not_run'
EXPLORATORY_STATUSES = ['active','completed','abandoned']               // default 'active'
```

## 3. Schema specification (`quality-desk.ts`)

Conventions copied from `campaigns.ts` / `dashboard.ts`: `uuid('id').primaryKey().defaultRandom()`,
`workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'restrict' })`,
`timestamp(x, { withTimezone: true })`, and `(t) => [ index(...), check(...) ]`.

### Group 1 — suites, cases, history
`test_suites`: `id`, `workspace_id`, `name` (not null), `description`, `created_by`,
`created_at`, `updated_at`, `deleted_at` (nullable). Partial unique
`(workspace_id, name) WHERE deleted_at IS NULL`; index `(workspace_id, created_at)`.

`test_cases`: `id`, `workspace_id`, `suite_id` (nullable FK `test_suites` `ON DELETE SET NULL`),
`title` (not null), `steps` (`jsonb NOT NULL DEFAULT '[]'`, `{ action; expected? }[]`),
`expected`, `priority` (enum, default `medium`), `type` (enum, default `functional`),
`status` (enum, default `draft`), `owner`, `tags` (`jsonb NOT NULL DEFAULT '[]'`),
`version` (`integer NOT NULL DEFAULT 1`), `created_by`, `created_at`, `updated_at`,
`deleted_at`. Indexes `(workspace_id, suite_id)`, `(workspace_id, status)`,
`(workspace_id, deleted_at)`; checks on the three enums and `version >= 1`.

`test_case_history`: `id`, `workspace_id`, `case_id` (FK `test_cases` `ON DELETE CASCADE`),
`version`, `snapshot` (`jsonb NOT NULL`), `changed_by`, `changed_at`. Unique
`(case_id, version)`; index `(workspace_id, case_id, changed_at)`; check `version >= 1`.

### Group 2 — requirements and links
`requirements`: `id`, `workspace_id`, `source`, `external_id`, `title`, `link`,
`created_at`, `updated_at`. Unique `(workspace_id, source, external_id)`; index
`(workspace_id, source)`.

`requirement_links`: `id`, `workspace_id`, `requirement_id` (FK `requirements` `CASCADE`),
`case_id` (FK `test_cases` `CASCADE`), `created_at`. Unique `(requirement_id, case_id)`;
indexes `(workspace_id, requirement_id)`, `(workspace_id, case_id)`.

### Group 3 — plans
`test_plans`: `id`, `workspace_id`, `name`, `release`, `scope`, `starts_on` (`date`),
`ends_on` (`date`), `owner`, `status` (enum, default `draft`), `created_by`, `created_at`,
`updated_at`. Indexes `(workspace_id, status)`, `(workspace_id, release)`; check on the enum
and `ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on`.

`test_plan_cases`: `id`, `workspace_id`, `plan_id` (FK `test_plans` `CASCADE`), `case_id`
(FK `test_cases` `CASCADE`), `created_at`. Unique `(plan_id, case_id)`; indexes
`(workspace_id, plan_id)`, `(workspace_id, case_id)`.

### Group 4 — manual runs and results
`manual_runs`: `id`, `workspace_id`, `plan_id` (nullable FK `test_plans` `ON DELETE SET NULL`),
`name`, `status` (enum, default `in_progress`), `started_at` (not null, default now),
`finished_at`, `created_by`, `created_at`. Indexes `(workspace_id, plan_id)`,
`(workspace_id, status)`; check on the enum.

`manual_results`: `id`, `workspace_id`, `run_id` (FK `manual_runs` `CASCADE`), `case_id`
(FK `test_cases` `CASCADE`), `status` (enum, default `not_run`), `notes`, `attachments`
(`jsonb NOT NULL DEFAULT '[]'`), `executed_by`, `executed_at`, `created_at`. Unique
`(run_id, case_id)`; indexes `(workspace_id, run_id)`, `(workspace_id, case_id)`,
`(workspace_id, status)`; check on the enum.

### Group 5 — exploratory sessions
`exploratory_sessions`: `id`, `workspace_id`, `charter` (not null), `duration_minutes`,
`notes`, `findings` (`jsonb NOT NULL DEFAULT '[]'`), `status` (enum, default `active`),
`created_by`, `started_at`, `finished_at`. Indexes `(workspace_id, status)`,
`(workspace_id, started_at)`; check on the enum and `duration_minutes IS NULL OR duration_minutes >= 0`.

### Group 6 — manual ↔ automated link
`case_automation_links`: `id`, `workspace_id`, `case_id` (FK `test_cases` `CASCADE`),
`test_stable_id` (text, not null — the existing `tests.stable_id` value), `created_at`.
Unique `(case_id, test_stable_id)`; indexes `(workspace_id, test_stable_id)`,
`(workspace_id, case_id)`.

## 4. Ordered task list

1. **Add the vocabulary constants** to `packages/db/src/schema/vocabularies.ts`.
2. **Add `packages/db/src/schema/quality-desk.ts`** with the eleven tables above; export it
   from `packages/db/src/schema/index.ts`.
3. **Generate the single migration**: `pnpm db:generate`. This must emit exactly one
   `packages/db/drizzle/0070_*.sql`, one `meta/0070_snapshot.json`, and one appended
   `_journal.json` entry. If a descriptive tag is wanted, rename the `.sql` file and the
   journal `tag` to `0070_quality_desk` together (the snapshot filename stays
   `0070_snapshot.json`) and re-run `pnpm db:check`; otherwise keep the generated tag.
   Do **not** hand-write or split into six files.
4. **Review the generated SQL** for: eleven `CREATE TABLE`s; `workspace_id text NOT NULL
   REFERENCES workspaces(id) ON DELETE restrict` on each; an index leading with
   `workspace_id` on each; every `check('<table>_<column>_check', …)`; `test_cases.version >= 1`
   and the date/duration checks. Add nothing the schema did not declare.
5. **Register tenancy**: add eleven rows to `docs/quality/tenancy-scope.json`, each
   `{"scope":"workspace","column":"not-null","reason":"…"}`.
6. **Update the schema/migration drift test**: add the eleven tables to the workspace-scoped
   list in `packages/db/src/schema/constraints.test.ts` (~lines 295–317).
7. **Update the journal expectation**: append the new tag to the exact expected list in
   `tests/integration/src/migrations.test.ts` (~line 214). `readMigrations()` refuses a
   journal/file mismatch, so the tag and file name must agree.
8. **Add tests** (red-first; write them, watch them fail before the schema exists, then add
   the schema):
   - `packages/db/src/schema/quality-desk.test.ts` — pure schema assertions: eleven tables
     exported, enum columns carry `check`, `workspace_id` is `notNull` with a `restrict`
     key, and every table has an index leading with `workspace_id`.
   - `tests/integration/src/quality-desk.test.ts` — against the real PGlite graph:
     cross-workspace isolation (a row in `ws-a` is invisible to `ws-b`), the workspace FK
     refuses an unregistered id, soft-delete keeps `test_case_history`, `manual_results`
     cascades with its run, and an out-of-vocabulary `status` is refused by the DB.
9. **No backlog entry.** Do not touch `docs/quality/schema-migration-backlog.md`; this
   migration is additive.

## 5. Validation

Run, in order:

```bash
pnpm db:generate        # regenerates the one migration and runs enum-source-constraints
pnpm db:check           # drizzle journal/snapshot consistency
pnpm tenancy:check      # every table classified, no boundary weakened
pnpm --filter @lupin/db build
pnpm --filter @lupin/db typecheck
pnpm --filter @lupin/db lint
pnpm --filter @lupin/db test
pnpm --filter @lupin/integration-tests test   # PGlite graph + isolation
```

Before merge, `pnpm verify:local`. The integration suite compares the migration graph
against the built Drizzle schema, so `--filter @lupin/db build` must run before it.

## 6. Risks and guards

- **Do not split.** The whole value is one journal entry. If `db:generate` is run twice
  (e.g. after fixing a column) it will emit `0070` then `0071`; delete the second and the
  stray snapshot/journal entry, fix the schema, and regenerate once.
- **FK ordering** is handled by `drizzle-kit generate`; do not hand-reorder the SQL.
- **Partial unique index** on `test_suites(workspace_id, name) WHERE deleted_at IS NULL` is
  deliberate: a soft-deleted name must be reusable. Use Drizzle's `.where(sql\`…\`)`.
- **Enum drift**: the DB enums are the first copy; when the API lands, `shared-contracts`
  must mirror them and a test must compare the two (the `vocabularies.ts` precedent).
- **`0070` is unreleased**: if this branch is ever rebased onto a newer `main` that took
  `0070`, renumber and re-check the journal tag; the migration has not shipped, so
  renumbering is safe.

## 7. Out of scope (follow-up)

`/api/v1/cases`, `/api/v1/plans`, `/api/v1/requirements`, `/api/v1/exploratory` routes and
their authz rows; the Tests UI (Cases, Plans, execution, traceability matrix); artifact
upload for manual evidence; OpenAPI regeneration; capability-register updates. This plan
delivers the schema and the single migration those depend on.
