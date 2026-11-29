CREATE EXTENSION IF NOT EXISTS pgcrypto;--> statement-breakpoint
CREATE TYPE "public"."detail_status" AS ENUM('pending', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."google_status" AS ENUM('ok', 'expired', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."job_fit" AS ENUM('strong', 'possible', 'weak');--> statement-breakpoint
CREATE TYPE "public"."key_status" AS ENUM('ok', 'invalid', 'rate_limited');--> statement-breakpoint
CREATE TYPE "public"."llm_provider" AS ENUM('groq', 'gemini');--> statement-breakpoint
CREATE TYPE "public"."notice_kind" AS ENUM('llm_key', 'google', 'sheet');--> statement-breakpoint
CREATE TYPE "public"."tg_status" AS ENUM('active', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."user_job_status" AS ENUM('pending', 'scored', 'alerted', 'applied', 'saved', 'skipped', 'expired', 'score_failed');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('active', 'disabled');--> statement-breakpoint
CREATE TABLE "google_connections" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"key_version" smallint NOT NULL,
	"scopes" text NOT NULL,
	"sheet_id" text,
	"sheet_url" text,
	"status" "google_status" DEFAULT 'ok' NOT NULL,
	"last_sync_at" timestamp with time zone,
	"last_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invite_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"created_by" uuid,
	"used_by" uuid,
	"used_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invite_codes_code_unique" UNIQUE("code"),
	CONSTRAINT "invite_codes_used_by_unique" UNIQUE("used_by")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"employment_type" text,
	"salary" text,
	"hours_per_week" text,
	"skills" text,
	"description" text,
	"page_text" text,
	"detail_status" "detail_status" DEFAULT 'pending' NOT NULL,
	"detail_attempts" smallint DEFAULT 0 NOT NULL,
	"keywords_hit" text[] DEFAULT '{}' NOT NULL,
	"found_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link_tokens" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" "llm_provider" NOT NULL,
	"priority" smallint NOT NULL,
	"key_enc" text NOT NULL,
	"key_version" smallint NOT NULL,
	"last4" char(4) NOT NULL,
	"model" text NOT NULL,
	"status" "key_status" DEFAULT 'ok' NOT NULL,
	"last_error" text,
	"last_ok_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "llm_keys_user_id_priority_key" UNIQUE("user_id","priority"),
	CONSTRAINT "llm_keys_user_id_provider_key" UNIQUE("user_id","provider"),
	CONSTRAINT "llm_keys_priority_check" CHECK ("llm_keys"."priority" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"user_id" uuid NOT NULL,
	"kind" "notice_kind" NOT NULL,
	"last_sent_at" timestamp with time zone NOT NULL,
	CONSTRAINT "notices_user_id_kind_pk" PRIMARY KEY("user_id","kind")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"profile_text" text NOT NULL,
	"keywords" text[] NOT NULL,
	"exclude_terms" text[] DEFAULT '{}' NOT NULL,
	"min_score" smallint DEFAULT 75 NOT NULL,
	"alerts_paused" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_profile_text_check" CHECK (char_length("profiles"."profile_text") BETWEEN 20 AND 4000),
	CONSTRAINT "profiles_keywords_check" CHECK (cardinality("profiles"."keywords") BETWEEN 1 AND 5),
	CONSTRAINT "profiles_exclude_terms_check" CHECK (cardinality("profiles"."exclude_terms") <= 20),
	CONSTRAINT "profiles_min_score_check" CHECK ("profiles"."min_score" BETWEEN 50 AND 95)
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"stage" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"ok" boolean,
	"stats" jsonb DEFAULT '{}' NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "telegram_links" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"chat_id" bigint NOT NULL,
	"tg_user_id" bigint NOT NULL,
	"username" text,
	"status" "tg_status" DEFAULT 'active' NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_links_chat_id_unique" UNIQUE("chat_id"),
	CONSTRAINT "telegram_links_tg_user_id_unique" UNIQUE("tg_user_id")
);
--> statement-breakpoint
CREATE TABLE "user_jobs" (
	"user_id" uuid NOT NULL,
	"job_id" text NOT NULL,
	"status" "user_job_status" DEFAULT 'pending' NOT NULL,
	"score" smallint,
	"fit" "job_fit",
	"reasons" text,
	"red_flags" text,
	"model" text,
	"score_attempts" smallint DEFAULT 0 NOT NULL,
	"sheet_row" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"scored_at" timestamp with time zone,
	"alerted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"synced_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_jobs_user_id_job_id_pk" PRIMARY KEY("user_id","job_id"),
	CONSTRAINT "user_jobs_score_check" CHECK ("user_jobs"."score" BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"google_sub" text NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"status" "user_status" DEFAULT 'active' NOT NULL,
	"onboarded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_google_sub_unique" UNIQUE("google_sub")
);
--> statement-breakpoint
ALTER TABLE "google_connections" ADD CONSTRAINT "google_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_codes" ADD CONSTRAINT "invite_codes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_codes" ADD CONSTRAINT "invite_codes_used_by_users_id_fk" FOREIGN KEY ("used_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_tokens" ADD CONSTRAINT "link_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_keys" ADD CONSTRAINT "llm_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_links" ADD CONSTRAINT "telegram_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_jobs" ADD CONSTRAINT "user_jobs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_jobs" ADD CONSTRAINT "user_jobs_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jobs_detail_queue" ON "jobs" USING btree ("detail_status","found_at") WHERE "jobs"."detail_status" = 'pending';--> statement-breakpoint
CREATE INDEX "jobs_found_at" ON "jobs" USING btree ("found_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "runs_stage_started" ON "runs" USING btree ("stage","started_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "user_jobs_status" ON "user_jobs" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "user_jobs_scored" ON "user_jobs" USING btree ("user_id","scored_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "user_jobs_unsynced" ON "user_jobs" USING btree ("user_id") WHERE "user_jobs"."synced_at" IS NULL;
--> statement-breakpoint
CREATE VIEW "public"."admin_user_status" AS
SELECT
  u.id, u.name, u.email, u.role, u.status, u.created_at, u.onboarded_at,
  EXISTS (SELECT 1 FROM llm_keys k WHERE k.user_id = u.id AND k.status = 'ok')      AS key_ok,
  tl.status                                                                          AS telegram_status,
  gc.status                                                                          AS google_status,
  (SELECT max(uj.scored_at) FROM user_jobs uj WHERE uj.user_id = u.id)               AS last_scored_at
FROM users u
LEFT JOIN telegram_links tl     ON tl.user_id = u.id
LEFT JOIN google_connections gc ON gc.user_id = u.id;
