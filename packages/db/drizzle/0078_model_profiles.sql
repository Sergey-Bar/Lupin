ALTER TABLE "model_config" ALTER COLUMN "id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "model_config" ALTER COLUMN "updated_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "name" text DEFAULT 'Default' NOT NULL;--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "approved_by" text;--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "created_by" text DEFAULT 'system' NOT NULL;--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "model_config" ADD COLUMN "updated_by" text;--> statement-breakpoint
CREATE UNIQUE INDEX "model_config_workspace_name_idx" ON "model_config" USING btree ("workspace_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "model_config_one_active_idx" ON "model_config" USING btree ("workspace_id") WHERE "model_config"."active" = true;--> statement-breakpoint
ALTER TABLE "model_config" ADD CONSTRAINT "model_config_provider_check" CHECK ("model_config"."provider" IN ('kilo', 'ollama'));--> statement-breakpoint
ALTER TABLE "model_config" ADD CONSTRAINT "model_config_status_check" CHECK ("model_config"."status" IN ('pending', 'approved', 'rejected'));--> statement-breakpoint
ALTER TABLE "model_config" ADD CONSTRAINT "model_config_name_check" CHECK (length(trim("model_config"."name")) > 0);--> statement-breakpoint
ALTER TABLE "model_config" ADD CONSTRAINT "model_config_temperature_check" CHECK ("model_config"."temperature" IS NULL OR ("model_config"."temperature" >= 0 AND "model_config"."temperature" <= 2));--> statement-breakpoint
ALTER TABLE "model_config" ADD CONSTRAINT "model_config_max_tokens_check" CHECK ("model_config"."max_tokens" IS NULL OR "model_config"."max_tokens" > 0);