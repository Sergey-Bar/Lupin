CREATE TABLE "share_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text NOT NULL,
	"redaction_profile" text DEFAULT 'standard' NOT NULL,
	"snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_accessed_at" timestamp with time zone,
	"access_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "share_links_resource_type_check" CHECK ("share_links"."resource_type" in ('dashboard', 'report')),
	CONSTRAINT "share_links_redaction_profile_check" CHECK ("share_links"."redaction_profile" in ('standard', 'strict', 'none')),
	CONSTRAINT "share_links_access_count_check" CHECK ("share_links"."access_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "visual_review_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"review_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"reason" text NOT NULL,
	"decided_by" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visual_review_decisions_decision_check" CHECK ("visual_review_decisions"."decision" in ('approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "visual_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"project_id" uuid NOT NULL,
	"branch" text NOT NULL,
	"test_identity" text NOT NULL,
	"title" text,
	"baseline_artifact_id" uuid,
	"actual_artifact_id" uuid,
	"diff_artifact_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	CONSTRAINT "visual_reviews_status_check" CHECK ("visual_reviews"."status" in ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visual_review_decisions" ADD CONSTRAINT "visual_review_decisions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visual_review_decisions" ADD CONSTRAINT "visual_review_decisions_review_id_visual_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."visual_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visual_reviews" ADD CONSTRAINT "visual_reviews_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visual_reviews" ADD CONSTRAINT "visual_reviews_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "share_links_token_hash_unique" ON "share_links" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "share_links_workspace_created_idx" ON "share_links" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "share_links_workspace_resource_idx" ON "share_links" USING btree ("workspace_id","resource_type","resource_id");--> statement-breakpoint
CREATE INDEX "visual_review_decisions_workspace_review_idx" ON "visual_review_decisions" USING btree ("workspace_id","review_id","decided_at");--> statement-breakpoint
CREATE INDEX "visual_reviews_workspace_project_branch_idx" ON "visual_reviews" USING btree ("workspace_id","project_id","branch");--> statement-breakpoint
CREATE INDEX "visual_reviews_workspace_status_idx" ON "visual_reviews" USING btree ("workspace_id","status");