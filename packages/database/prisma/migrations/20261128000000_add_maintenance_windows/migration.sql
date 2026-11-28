CREATE TABLE "maintenance_windows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_windows_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "maintenance_windows_positive_duration_check"
      CHECK ("ends_at" > "starts_at")
);

CREATE TABLE "maintenance_monitors" (
    "maintenance_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "monitor_id" UUID NOT NULL,

    CONSTRAINT "maintenance_monitors_pkey"
      PRIMARY KEY ("maintenance_id", "monitor_id")
);

CREATE UNIQUE INDEX "maintenance_windows_workspace_id_id_key"
ON "maintenance_windows"("workspace_id", "id");

CREATE INDEX "maintenance_windows_workspace_interval_idx"
ON "maintenance_windows"("workspace_id", "starts_at", "ends_at");

CREATE INDEX "maintenance_monitors_workspace_monitor_idx"
ON "maintenance_monitors"("workspace_id", "monitor_id");

ALTER TABLE "maintenance_windows"
ADD CONSTRAINT "maintenance_windows_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "maintenance_monitors"
ADD CONSTRAINT "maintenance_monitors_window_workspace_fkey"
FOREIGN KEY ("workspace_id", "maintenance_id")
REFERENCES "maintenance_windows"("workspace_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "maintenance_monitors"
ADD CONSTRAINT "maintenance_monitors_monitor_workspace_fkey"
FOREIGN KEY ("workspace_id", "monitor_id")
REFERENCES "monitors"("workspace_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE;
