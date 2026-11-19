CREATE TYPE "MonitorMethod" AS ENUM ('GET', 'HEAD');
CREATE TYPE "MonitorHealth" AS ENUM (
    'PENDING',
    'HEALTHY',
    'SUSPECTED_FAILURE',
    'DOWN',
    'RECOVERING',
    'UNKNOWN',
    'PAUSED'
);

CREATE TABLE "monitors" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "url" VARCHAR(2048) NOT NULL,
    "method" "MonitorMethod" NOT NULL DEFAULT 'GET',
    "interval_seconds" INTEGER NOT NULL,
    "timeout_ms" INTEGER NOT NULL DEFAULT 10000,
    "assertions" JSONB NOT NULL DEFAULT '{"acceptedStatusRanges":[{"from":200,"to":299}]}'::jsonb,
    "max_latency_ms" INTEGER,
    "failure_threshold" INTEGER NOT NULL DEFAULT 3,
    "recovery_threshold" INTEGER NOT NULL DEFAULT 2,
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "generation" INTEGER NOT NULL DEFAULT 1,
    "next_due_at" TIMESTAMPTZ(6),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "monitors_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "monitors_name_length_check" CHECK (char_length("name") BETWEEN 1 AND 100),
    CONSTRAINT "monitors_url_length_check" CHECK (char_length("url") BETWEEN 1 AND 2048),
    CONSTRAINT "monitors_interval_seconds_check" CHECK ("interval_seconds" IN (60, 300, 900)),
    CONSTRAINT "monitors_timeout_ms_check" CHECK ("timeout_ms" BETWEEN 1000 AND 15000),
    CONSTRAINT "monitors_max_latency_ms_check" CHECK ("max_latency_ms" IS NULL OR "max_latency_ms" > 0),
    CONSTRAINT "monitors_failure_threshold_check" CHECK ("failure_threshold" BETWEEN 2 AND 5),
    CONSTRAINT "monitors_recovery_threshold_check" CHECK ("recovery_threshold" BETWEEN 1 AND 3),
    CONSTRAINT "monitors_generation_check" CHECK ("generation" >= 1)
);

CREATE TABLE "monitor_secrets" (
    "monitor_id" UUID NOT NULL,
    "encrypted_headers" BYTEA NOT NULL,
    "key_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "monitor_secrets_pkey" PRIMARY KEY ("monitor_id"),
    CONSTRAINT "monitor_secrets_key_version_check" CHECK ("key_version" >= 1)
);

CREATE TABLE "monitor_state" (
    "monitor_id" UUID NOT NULL,
    "health" "MonitorHealth" NOT NULL DEFAULT 'PENDING',
    "last_observed_health" "MonitorHealth",
    "last_result_at" TIMESTAMPTZ(6),
    "last_scheduled_at" TIMESTAMPTZ(6),
    "failure_streak" INTEGER NOT NULL DEFAULT 0,
    "recovery_streak" INTEGER NOT NULL DEFAULT 0,
    "active_incident_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "monitor_state_pkey" PRIMARY KEY ("monitor_id"),
    CONSTRAINT "monitor_state_failure_streak_check" CHECK ("failure_streak" >= 0),
    CONSTRAINT "monitor_state_recovery_streak_check" CHECK ("recovery_streak" >= 0),
    CONSTRAINT "monitor_state_version_check" CHECK ("version" >= 1)
);

CREATE UNIQUE INDEX "monitors_workspace_id_id_key" ON "monitors"("workspace_id", "id");
CREATE INDEX "monitors_workspace_schedule_idx" ON "monitors"("workspace_id", "enabled", "next_due_at");

ALTER TABLE "monitors"
ADD CONSTRAINT "monitors_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "monitor_secrets"
ADD CONSTRAINT "monitor_secrets_monitor_id_fkey"
FOREIGN KEY ("monitor_id") REFERENCES "monitors"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "monitor_state"
ADD CONSTRAINT "monitor_state_monitor_id_fkey"
FOREIGN KEY ("monitor_id") REFERENCES "monitors"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
