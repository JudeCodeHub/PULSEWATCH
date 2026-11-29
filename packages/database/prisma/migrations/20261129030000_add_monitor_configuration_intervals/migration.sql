CREATE TABLE "monitor_configuration_intervals" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "monitor_id" UUID NOT NULL,
  "generation" INTEGER NOT NULL,
  "interval_seconds" INTEGER NOT NULL,
  "paused" BOOLEAN NOT NULL,
  "effective_from" TIMESTAMPTZ(6) NOT NULL,
  "effective_to" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "monitor_configuration_intervals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "monitor_configuration_intervals_monitor_fkey"
    FOREIGN KEY ("workspace_id", "monitor_id")
    REFERENCES "monitors"("workspace_id", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "monitor_configuration_intervals_valid_range_check"
    CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from")
);

CREATE UNIQUE INDEX "monitor_configuration_intervals_generation_key"
  ON "monitor_configuration_intervals"("monitor_id", "generation");

CREATE UNIQUE INDEX "monitor_configuration_intervals_active_key"
  ON "monitor_configuration_intervals"("monitor_id")
  WHERE "effective_to" IS NULL;

CREATE INDEX "monitor_configuration_intervals_history_idx"
  ON "monitor_configuration_intervals"(
    "workspace_id",
    "monitor_id",
    "effective_from"
  );
