CREATE TABLE "smart_tag_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"tag" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"thresholds" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "smart_tag_rules" ADD CONSTRAINT "smart_tag_rules_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "smart_tag_rules_workspace_tag_idx" ON "smart_tag_rules" USING btree ("workspace_id","tag");--> statement-breakpoint
CREATE INDEX "smart_tag_rules_workspace_idx" ON "smart_tag_rules" USING btree ("workspace_id");