-- S4 data lifecycle: partitioned archival tables for runs, tests, events, audit and
-- artifacts, plus the queue's dead-letter table. Retention is owned by
-- `workspaces.run_retention_days` and `apps/api/src/services/retention-service.ts`;
-- each archive is range-partitioned on `created_at` with a default partition until
-- month partitions are rolled forward.
CREATE TABLE "artifacts_archive" (
	"id" uuid NOT NULL,
	"workspace_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "artifacts_archive_id_created_at_pk" PRIMARY KEY("id","created_at")
) PARTITION BY RANGE ("created_at");
--> statement-breakpoint
CREATE TABLE "audit_events_archive" (
	"id" uuid NOT NULL,
	"workspace_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "audit_events_archive_id_created_at_pk" PRIMARY KEY("id","created_at")
) PARTITION BY RANGE ("created_at");
--> statement-breakpoint
CREATE TABLE "dead_letter_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"job_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"reason" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"redriven_at" timestamp with time zone,
	"discarded_at" timestamp with time zone,
	CONSTRAINT "dead_letter_jobs_attempt_check" CHECK ("dead_letter_jobs"."attempt" >= 1)
);
--> statement-breakpoint
CREATE TABLE "run_events_archive" (
	"event_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "run_events_archive_event_id_created_at_pk" PRIMARY KEY("event_id","created_at")
) PARTITION BY RANGE ("created_at");
--> statement-breakpoint
CREATE TABLE "runs_archive" (
	"id" uuid NOT NULL,
	"workspace_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "runs_archive_id_created_at_pk" PRIMARY KEY("id","created_at")
) PARTITION BY RANGE ("created_at");
--> statement-breakpoint
CREATE TABLE "tests_archive" (
	"id" uuid NOT NULL,
	"workspace_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "tests_archive_id_created_at_pk" PRIMARY KEY("id","created_at")
) PARTITION BY RANGE ("created_at");
--> statement-breakpoint
CREATE TABLE "artifacts_archive_default" PARTITION OF "artifacts_archive" DEFAULT;--> statement-breakpoint
CREATE TABLE "audit_events_archive_default" PARTITION OF "audit_events_archive" DEFAULT;--> statement-breakpoint
CREATE TABLE "run_events_archive_default" PARTITION OF "run_events_archive" DEFAULT;--> statement-breakpoint
CREATE TABLE "runs_archive_default" PARTITION OF "runs_archive" DEFAULT;--> statement-breakpoint
CREATE TABLE "tests_archive_default" PARTITION OF "tests_archive" DEFAULT;--> statement-breakpoint
ALTER TABLE "artifacts_archive" ADD CONSTRAINT "artifacts_archive_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events_archive" ADD CONSTRAINT "audit_events_archive_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dead_letter_jobs" ADD CONSTRAINT "dead_letter_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_events_archive" ADD CONSTRAINT "run_events_archive_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs_archive" ADD CONSTRAINT "runs_archive_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tests_archive" ADD CONSTRAINT "tests_archive_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artifacts_archive_workspace_created_idx" ON "artifacts_archive" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_events_archive_workspace_created_idx" ON "audit_events_archive" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "dead_letter_jobs_workspace_created_idx" ON "dead_letter_jobs" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "dead_letter_jobs_workspace_run_idx" ON "dead_letter_jobs" USING btree ("workspace_id","run_id");--> statement-breakpoint
CREATE INDEX "run_events_archive_workspace_created_idx" ON "run_events_archive" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "runs_archive_workspace_created_idx" ON "runs_archive" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "tests_archive_workspace_run_created_idx" ON "tests_archive" USING btree ("workspace_id","run_id","created_at");
