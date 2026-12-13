CREATE TABLE "quality_index_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"day" date NOT NULL,
	"window_key" text NOT NULL,
	"index" jsonb NOT NULL,
	"composite" double precision,
	"confidence" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "quality_index_snapshots" ADD CONSTRAINT "quality_index_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_index_snapshots" ADD CONSTRAINT "quality_index_snapshots_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quality_index_snapshots_day_idx" ON "quality_index_snapshots" USING btree ("workspace_id","project_id","day","window_key");--> statement-breakpoint
CREATE INDEX "quality_index_snapshots_recent_idx" ON "quality_index_snapshots" USING btree ("workspace_id","project_id","day");