CREATE TABLE "run_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"preset" text NOT NULL,
	"plan" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"command_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
ALTER TABLE "run_campaigns" ADD CONSTRAINT "run_campaigns_preset_check" CHECK ("preset" in ('tests', 'everything'));--> statement-breakpoint
ALTER TABLE "run_campaigns" ADD CONSTRAINT "run_campaigns_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_campaigns" ADD CONSTRAINT "run_campaigns_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "run_campaigns_workspace_created_idx" ON "run_campaigns" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "run_campaigns_project_created_idx" ON "run_campaigns" USING btree ("project_id","created_at");--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_campaign_id_run_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."run_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runs_workspace_campaign_idx" ON "runs" USING btree ("workspace_id","campaign_id");