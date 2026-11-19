CREATE TYPE "CheckRunState" AS ENUM (
    'PLANNED',
    'DISPATCHED',
    'RUNNING',
    'COMPLETED',
    'SKIPPED',
    'EXPIRED'
);

CREATE TYPE "CheckOutcome" AS ENUM (
    'SUCCESS',
    'FAILURE',
    'SKIPPED',
    'UNKNOWN',
    'SYSTEM_ERROR'
);

CREATE TABLE "check_runs" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "monitor_id" UUID NOT NULL,
    "generation" INTEGER NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
    "state" "CheckRunState" NOT NULL DEFAULT 'PLANNED',
    "lease_until" TIMESTAMPTZ(6),
    "fencing_token" BIGINT NOT NULL DEFAULT 0,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "check_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "check_runs_generation_check" CHECK ("generation" >= 1),
    CONSTRAINT "check_runs_fencing_token_check" CHECK ("fencing_token" >= 0),
    CONSTRAINT "check_runs_attempt_count_check" CHECK ("attempt_count" >= 0),
    CONSTRAINT "check_runs_times_check" CHECK (
        "started_at" IS NULL OR "completed_at" IS NULL OR "completed_at" >= "started_at"
    )
);

CREATE TABLE "check_results" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "monitor_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "completed_at" TIMESTAMPTZ(6) NOT NULL,
    "outcome" "CheckOutcome" NOT NULL,
    "status_code" INTEGER,
    "duration_ms" INTEGER,
    "region" VARCHAR(64) NOT NULL,
    "safe_error_code" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "check_results_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "check_results_times_check" CHECK ("completed_at" >= "started_at"),
    CONSTRAINT "check_results_status_code_check" CHECK ("status_code" IS NULL OR "status_code" BETWEEN 100 AND 599),
    CONSTRAINT "check_results_duration_ms_check" CHECK ("duration_ms" IS NULL OR "duration_ms" >= 0),
    CONSTRAINT "check_results_region_check" CHECK (char_length("region") BETWEEN 1 AND 64)
);

CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(64) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatched_at" TIMESTAMPTZ(6),
    "retry_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "last_error_code" VARCHAR(64),

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "outbox_events_kind_check" CHECK (char_length("kind") BETWEEN 1 AND 64),
    CONSTRAINT "outbox_events_attempt_count_check" CHECK ("attempt_count" >= 0)
);

CREATE UNIQUE INDEX "check_runs_monitor_generation_scheduled_key"
ON "check_runs"("monitor_id", "generation", "scheduled_at");

CREATE UNIQUE INDEX "check_runs_result_identity_key"
ON "check_runs"("id", "workspace_id", "monitor_id", "scheduled_at");

CREATE INDEX "check_runs_state_lease_idx" ON "check_runs"("state", "lease_until");
CREATE UNIQUE INDEX "check_results_run_id_key" ON "check_results"("run_id");
CREATE UNIQUE INDEX "check_results_run_identity_key"
ON "check_results"("run_id", "workspace_id", "monitor_id", "scheduled_at");
CREATE INDEX "check_results_monitor_scheduled_idx" ON "check_results"("monitor_id", "scheduled_at" DESC);
CREATE UNIQUE INDEX "outbox_events_kind_aggregate_key" ON "outbox_events"("kind", "aggregate_id");
CREATE INDEX "outbox_events_pending_idx" ON "outbox_events"("retry_at", "created_at")
WHERE "dispatched_at" IS NULL;

ALTER TABLE "check_runs"
ADD CONSTRAINT "check_runs_monitor_tenant_fkey"
FOREIGN KEY ("workspace_id", "monitor_id") REFERENCES "monitors"("workspace_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "check_results"
ADD CONSTRAINT "check_results_run_identity_fkey"
FOREIGN KEY ("run_id", "workspace_id", "monitor_id", "scheduled_at")
REFERENCES "check_runs"("id", "workspace_id", "monitor_id", "scheduled_at")
ON DELETE CASCADE ON UPDATE CASCADE;
