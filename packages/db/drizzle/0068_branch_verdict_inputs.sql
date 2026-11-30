CREATE TABLE "branch_verdict_inputs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"branch" text NOT NULL,
	"commit" text NOT NULL,
	"base" text,
	"changed_files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "branch_verdict_inputs" ADD CONSTRAINT "branch_verdict_inputs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_verdict_inputs" ADD CONSTRAINT "branch_verdict_inputs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "branch_verdict_inputs_project_branch_commit_idx" ON "branch_verdict_inputs" USING btree ("project_id","branch","commit");--> statement-breakpoint
CREATE INDEX "branch_verdict_inputs_workspace_idx" ON "branch_verdict_inputs" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "branch_verdict_inputs_project_updated_idx" ON "branch_verdict_inputs" USING btree ("project_id","updated_at");