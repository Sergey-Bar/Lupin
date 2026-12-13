CREATE TABLE "case_automation_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"case_id" uuid NOT NULL,
	"test_stable_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exploratory_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"charter" text NOT NULL,
	"duration_minutes" integer,
	"notes" text,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "exploratory_sessions_status_check" CHECK ("exploratory_sessions"."status" in ('active', 'completed', 'abandoned')),
	CONSTRAINT "exploratory_sessions_duration_check" CHECK ("exploratory_sessions"."duration_minutes" is null or "exploratory_sessions"."duration_minutes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "manual_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"run_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"status" text DEFAULT 'not_run' NOT NULL,
	"notes" text,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"executed_by" text,
	"executed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manual_results_status_check" CHECK ("manual_results"."status" in ('not_run', 'passed', 'failed', 'blocked', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "manual_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"plan_id" uuid,
	"name" text,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manual_runs_status_check" CHECK ("manual_runs"."status" in ('in_progress', 'completed', 'abandoned'))
);
--> statement-breakpoint
CREATE TABLE "requirement_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"requirement_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"title" text NOT NULL,
	"link" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_case_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"case_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"changed_by" text,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "test_case_history_version_check" CHECK ("test_case_history"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "test_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"suite_id" uuid,
	"title" text NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expected" text,
	"priority" text DEFAULT 'medium' NOT NULL,
	"type" text DEFAULT 'functional' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"owner" text,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "test_cases_priority_check" CHECK ("test_cases"."priority" in ('critical', 'high', 'medium', 'low')),
	CONSTRAINT "test_cases_type_check" CHECK ("test_cases"."type" in ('functional', 'smoke', 'regression', 'performance', 'security', 'accessibility', 'usability', 'other')),
	CONSTRAINT "test_cases_status_check" CHECK ("test_cases"."status" in ('draft', 'active', 'deprecated', 'archived')),
	CONSTRAINT "test_cases_version_check" CHECK ("test_cases"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "test_plan_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"plan_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"release" text,
	"scope" text,
	"starts_on" date,
	"ends_on" date,
	"owner" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "test_plans_status_check" CHECK ("test_plans"."status" in ('draft', 'active', 'completed', 'archived')),
	CONSTRAINT "test_plans_dates_check" CHECK ("test_plans"."ends_on" is null or "test_plans"."starts_on" is null or "test_plans"."ends_on" >= "test_plans"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "test_suites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "case_automation_links" ADD CONSTRAINT "case_automation_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_automation_links" ADD CONSTRAINT "case_automation_links_case_id_test_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."test_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exploratory_sessions" ADD CONSTRAINT "exploratory_sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_results" ADD CONSTRAINT "manual_results_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_results" ADD CONSTRAINT "manual_results_run_id_manual_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."manual_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_results" ADD CONSTRAINT "manual_results_case_id_test_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."test_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_runs" ADD CONSTRAINT "manual_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_runs" ADD CONSTRAINT "manual_runs_plan_id_test_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."test_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_links" ADD CONSTRAINT "requirement_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_links" ADD CONSTRAINT "requirement_links_requirement_id_requirements_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "public"."requirements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_links" ADD CONSTRAINT "requirement_links_case_id_test_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."test_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirements" ADD CONSTRAINT "requirements_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_case_history" ADD CONSTRAINT "test_case_history_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_case_history" ADD CONSTRAINT "test_case_history_case_id_test_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."test_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_suite_id_test_suites_id_fk" FOREIGN KEY ("suite_id") REFERENCES "public"."test_suites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_plan_cases" ADD CONSTRAINT "test_plan_cases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_plan_cases" ADD CONSTRAINT "test_plan_cases_plan_id_test_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."test_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_plan_cases" ADD CONSTRAINT "test_plan_cases_case_id_test_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."test_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_plans" ADD CONSTRAINT "test_plans_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_suites" ADD CONSTRAINT "test_suites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "case_automation_links_case_test_unique" ON "case_automation_links" USING btree ("case_id","test_stable_id");--> statement-breakpoint
CREATE INDEX "case_automation_links_workspace_test_idx" ON "case_automation_links" USING btree ("workspace_id","test_stable_id");--> statement-breakpoint
CREATE INDEX "case_automation_links_workspace_case_idx" ON "case_automation_links" USING btree ("workspace_id","case_id");--> statement-breakpoint
CREATE INDEX "exploratory_sessions_workspace_status_idx" ON "exploratory_sessions" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "exploratory_sessions_workspace_started_idx" ON "exploratory_sessions" USING btree ("workspace_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "manual_results_run_case_unique" ON "manual_results" USING btree ("run_id","case_id");--> statement-breakpoint
CREATE INDEX "manual_results_workspace_run_idx" ON "manual_results" USING btree ("workspace_id","run_id");--> statement-breakpoint
CREATE INDEX "manual_results_workspace_case_idx" ON "manual_results" USING btree ("workspace_id","case_id");--> statement-breakpoint
CREATE INDEX "manual_results_workspace_status_idx" ON "manual_results" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "manual_runs_workspace_plan_idx" ON "manual_runs" USING btree ("workspace_id","plan_id");--> statement-breakpoint
CREATE INDEX "manual_runs_workspace_status_idx" ON "manual_runs" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "requirement_links_requirement_case_unique" ON "requirement_links" USING btree ("requirement_id","case_id");--> statement-breakpoint
CREATE INDEX "requirement_links_workspace_requirement_idx" ON "requirement_links" USING btree ("workspace_id","requirement_id");--> statement-breakpoint
CREATE INDEX "requirement_links_workspace_case_idx" ON "requirement_links" USING btree ("workspace_id","case_id");--> statement-breakpoint
CREATE UNIQUE INDEX "requirements_workspace_source_external_unique" ON "requirements" USING btree ("workspace_id","source","external_id");--> statement-breakpoint
CREATE INDEX "requirements_workspace_source_idx" ON "requirements" USING btree ("workspace_id","source");--> statement-breakpoint
CREATE UNIQUE INDEX "test_case_history_case_version_unique" ON "test_case_history" USING btree ("case_id","version");--> statement-breakpoint
CREATE INDEX "test_case_history_workspace_case_idx" ON "test_case_history" USING btree ("workspace_id","case_id","changed_at");--> statement-breakpoint
CREATE INDEX "test_cases_workspace_suite_idx" ON "test_cases" USING btree ("workspace_id","suite_id");--> statement-breakpoint
CREATE INDEX "test_cases_workspace_status_idx" ON "test_cases" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "test_cases_workspace_deleted_idx" ON "test_cases" USING btree ("workspace_id","deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "test_plan_cases_plan_case_unique" ON "test_plan_cases" USING btree ("plan_id","case_id");--> statement-breakpoint
CREATE INDEX "test_plan_cases_workspace_plan_idx" ON "test_plan_cases" USING btree ("workspace_id","plan_id");--> statement-breakpoint
CREATE INDEX "test_plan_cases_workspace_case_idx" ON "test_plan_cases" USING btree ("workspace_id","case_id");--> statement-breakpoint
CREATE INDEX "test_plans_workspace_status_idx" ON "test_plans" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "test_plans_workspace_release_idx" ON "test_plans" USING btree ("workspace_id","release");--> statement-breakpoint
CREATE UNIQUE INDEX "test_suites_workspace_name_unique" ON "test_suites" USING btree ("workspace_id","name") WHERE "test_suites"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "test_suites_workspace_created_idx" ON "test_suites" USING btree ("workspace_id","created_at");