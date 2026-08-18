CREATE TYPE "public"."agent_run_status" AS ENUM('running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."api_key_kind" AS ENUM('live', 'test');--> statement-breakpoint
CREATE TYPE "public"."external_id_system" AS ENUM('ll2', 'jsr', 'cospar_object', 'norad', 'wiki_qid', 'operator_flight');--> statement-breakpoint
CREATE TYPE "public"."http_method" AS ENUM('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS');--> statement-breakpoint
CREATE TYPE "public"."launch_class" AS ENUM('orbital', 'suborbital', 'atmospheric_test');--> statement-breakpoint
CREATE TYPE "public"."launch_status" AS ENUM('scheduled', 'tbd', 'go', 'hold', 'in_flight', 'success', 'partial_failure', 'failure', 'prelaunch_failure', 'scrubbed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."net_precision" AS ENUM('second', 'minute', 'hour', 'day', 'month', 'quarter', 'year');--> statement-breakpoint
CREATE TYPE "public"."payload_destination" AS ENUM('leo', 'meo', 'geo', 'heo', 'tli', 'interplanetary', 'suborbital', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."recovery_method" AS ENUM('rtls', 'asds', 'catch', 'parachute', 'none');--> statement-breakpoint
CREATE TYPE "public"."recovery_outcome" AS ENUM('landed', 'lost', 'not_attempted');--> statement-breakpoint
CREATE TYPE "public"."source_kind" AS ENUM('structured_catalog', 'operator_manifest', 'official_report', 'contemporary_news', 'encyclopedia', 'footage', 'other');--> statement-breakpoint
CREATE TYPE "public"."stage_role" AS ENUM('booster', 'core', 'upper', 'kick', 'payload', 'escape_tower', 'fairing', 'shuttle_orbiter', 'shuttle_et', 'shuttle_srm');--> statement-breakpoint
CREATE TYPE "public"."summary_created_by" AS ENUM('researcher', 'agent', 'human');--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" "agent_run_status" NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"cursor" text,
	"previous_cursor" text,
	"counts" jsonb,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"kind" "api_key_kind" NOT NULL,
	"scopes" text[] NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"owner_label" text
);
--> statement-breakpoint
CREATE TABLE "booster_recoveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"launch_id" uuid NOT NULL,
	"launch_stage_id" uuid,
	"attempted" boolean NOT NULL,
	"method" "recovery_method" NOT NULL,
	"location" text,
	"outcome" "recovery_outcome" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "external_ids" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"launch_id" uuid NOT NULL,
	"system" "external_id_system" NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"key" text PRIMARY KEY NOT NULL,
	"api_key_id" uuid NOT NULL,
	"method" "http_method" NOT NULL,
	"path" text NOT NULL,
	"status" integer NOT NULL,
	"response_body" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "launch_merges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"loser_id" uuid NOT NULL,
	"survivor_id" uuid NOT NULL,
	"loser_public_id" text NOT NULL,
	"merged_at" timestamp with time zone NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "launch_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"launch_id" uuid NOT NULL,
	"stage_template_id" uuid NOT NULL,
	"serial" text,
	"outcome" text,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "launch_visual_bindings" (
	"launch_id" uuid PRIMARY KEY NOT NULL,
	"family_id" text NOT NULL,
	"config_id" text NOT NULL,
	"asset_override" text,
	"omitted_beats" text[] DEFAULT '{}'::text[] NOT NULL,
	"extra_beats" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "launches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"public_id" text NOT NULL,
	"cospar_series" text,
	"class" "launch_class" NOT NULL,
	"status" "launch_status" NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"net" timestamp with time zone NOT NULL,
	"net_precision" "net_precision" NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"vehicle_config_id" uuid,
	"name" text NOT NULL,
	"merged_into" uuid
);
--> statement-breakpoint
CREATE TABLE "payload_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"launch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"count" integer NOT NULL,
	"kind" text,
	"operator" text,
	"destination" "payload_destination" NOT NULL,
	"is_primary" boolean NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prompt_invocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"launch_id" uuid,
	"tag" text NOT NULL,
	"prompt_hash" text NOT NULL,
	"model" text NOT NULL,
	"tokens_in" integer NOT NULL,
	"tokens_out" integer NOT NULL,
	"ok" boolean NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"launch_id" uuid NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"kind" "source_kind" NOT NULL,
	"published_at" timestamp with time zone,
	"retrieved_at" timestamp with time zone,
	"weight" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stage_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_config_id" uuid NOT NULL,
	"key" text NOT NULL,
	"role" "stage_role" NOT NULL,
	"count" integer NOT NULL,
	"recoverable" boolean NOT NULL,
	"draw_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"launch_id" uuid NOT NULL,
	"body" text NOT NULL,
	"body_long" text,
	"prompt_tag" text,
	"model" text,
	"prompt_hash" text,
	"input_hash" text,
	"created_at" timestamp with time zone NOT NULL,
	"created_by" "summary_created_by" NOT NULL,
	"needs_review" boolean NOT NULL,
	"is_current" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"api_key_id" uuid,
	"ip_hash" text,
	"route" text NOT NULL,
	"method" "http_method" NOT NULL,
	"status" integer NOT NULL,
	"bytes" integer NOT NULL,
	"units" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicle_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" text NOT NULL,
	"display_name" text NOT NULL,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "booster_recoveries" ADD CONSTRAINT "booster_recoveries_launch_id_launches_id_fk" FOREIGN KEY ("launch_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booster_recoveries" ADD CONSTRAINT "booster_recoveries_launch_stage_id_launch_stages_id_fk" FOREIGN KEY ("launch_stage_id") REFERENCES "public"."launch_stages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_ids" ADD CONSTRAINT "external_ids_launch_id_launches_id_fk" FOREIGN KEY ("launch_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launch_merges" ADD CONSTRAINT "launch_merges_loser_id_launches_id_fk" FOREIGN KEY ("loser_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launch_merges" ADD CONSTRAINT "launch_merges_survivor_id_launches_id_fk" FOREIGN KEY ("survivor_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launch_stages" ADD CONSTRAINT "launch_stages_launch_id_launches_id_fk" FOREIGN KEY ("launch_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launch_stages" ADD CONSTRAINT "launch_stages_stage_template_id_stage_templates_id_fk" FOREIGN KEY ("stage_template_id") REFERENCES "public"."stage_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launch_visual_bindings" ADD CONSTRAINT "launch_visual_bindings_launch_id_launches_id_fk" FOREIGN KEY ("launch_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launches" ADD CONSTRAINT "launches_vehicle_config_id_vehicle_configs_id_fk" FOREIGN KEY ("vehicle_config_id") REFERENCES "public"."vehicle_configs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "launches" ADD CONSTRAINT "launches_merged_into_fk" FOREIGN KEY ("merged_into") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payload_groups" ADD CONSTRAINT "payload_groups_launch_id_launches_id_fk" FOREIGN KEY ("launch_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_invocations" ADD CONSTRAINT "prompt_invocations_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_invocations" ADD CONSTRAINT "prompt_invocations_launch_id_launches_id_fk" FOREIGN KEY ("launch_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_launch_id_launches_id_fk" FOREIGN KEY ("launch_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stage_templates" ADD CONSTRAINT "stage_templates_vehicle_config_id_vehicle_configs_id_fk" FOREIGN KEY ("vehicle_config_id") REFERENCES "public"."vehicle_configs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summaries" ADD CONSTRAINT "summaries_launch_id_launches_id_fk" FOREIGN KEY ("launch_id") REFERENCES "public"."launches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_events" ADD CONSTRAINT "usage_events_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_configs" ADD CONSTRAINT "vehicle_configs_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_key_hash_uidx" ON "api_keys" USING btree ("key_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "external_ids_system_value_uidx" ON "external_ids" USING btree ("system","value");--> statement-breakpoint
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "launches_public_id_uidx" ON "launches" USING btree ("public_id");--> statement-breakpoint
CREATE INDEX "launches_class_net_public_id_idx" ON "launches" USING btree ("class","net","public_id");--> statement-breakpoint
CREATE INDEX "launches_featured_net_idx" ON "launches" USING btree ("featured","net") WHERE "launches"."featured" = true;--> statement-breakpoint
CREATE INDEX "launches_updated_at_idx" ON "launches" USING btree ("updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stage_templates_config_key_uidx" ON "stage_templates" USING btree ("vehicle_config_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "summaries_launch_id_is_current_uidx" ON "summaries" USING btree ("launch_id") WHERE "summaries"."is_current" = true;--> statement-breakpoint
CREATE INDEX "usage_events_occurred_at_idx" ON "usage_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_configs_slug_uidx" ON "vehicle_configs" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_family_id_uidx" ON "vehicles" USING btree ("family_id");