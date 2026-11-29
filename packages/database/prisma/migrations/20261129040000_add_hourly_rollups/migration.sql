CREATE TABLE "hourly_rollups" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "monitor_id" UUID NOT NULL,
  "bucket_start" TIMESTAMPTZ(6) NOT NULL,
  "healthy_ms" INTEGER NOT NULL,
  "failed_ms" INTEGER NOT NULL,
  "unknown_ms" INTEGER NOT NULL,
  "excluded_ms" INTEGER NOT NULL,
  "latency_sum_ms" BIGINT NOT NULL,
  "latency_count" INTEGER NOT NULL,
  "max_latency_ms" INTEGER,
  "failure_count" INTEGER NOT NULL,
  "calculated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "hourly_rollups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hourly_rollups_workspace_fkey"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "hourly_rollups_monitor_fkey"
    FOREIGN KEY ("workspace_id", "monitor_id")
    REFERENCES "monitors"("workspace_id", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "hourly_rollups_nonnegative_check" CHECK (
    "healthy_ms" >= 0 AND "failed_ms" >= 0 AND "unknown_ms" >= 0
    AND "excluded_ms" >= 0 AND "latency_sum_ms" >= 0
    AND "latency_count" >= 0 AND "failure_count" >= 0
    AND ("max_latency_ms" IS NULL OR "max_latency_ms" >= 0)
  )
);

CREATE UNIQUE INDEX "hourly_rollups_monitor_bucket_key"
  ON "hourly_rollups"("monitor_id", "bucket_start");

CREATE INDEX "hourly_rollups_workspace_monitor_bucket_idx"
  ON "hourly_rollups"("workspace_id", "monitor_id", "bucket_start");
