CREATE TYPE "IncidentEventType" AS ENUM (
    'OPENED',
    'ACKNOWLEDGED',
    'UPDATE',
    'RECOVERY_STARTED',
    'RESOLVED'
);

CREATE TYPE "IncidentVisibility" AS ENUM ('PRIVATE', 'PUBLIC');

CREATE TABLE "incidents" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "monitor_id" UUID NOT NULL,
    "observed_start_at" TIMESTAMPTZ(6) NOT NULL,
    "detected_at" TIMESTAMPTZ(6) NOT NULL,
    "acknowledged_at" TIMESTAMPTZ(6),
    "acknowledged_by_id" UUID,
    "recovery_started_at" TIMESTAMPTZ(6),
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "incidents_detection_order_check" CHECK ("detected_at" >= "observed_start_at"),
    CONSTRAINT "incidents_acknowledgement_check" CHECK (
        ("acknowledged_at" IS NULL) = ("acknowledged_by_id" IS NULL)
    ),
    CONSTRAINT "incidents_recovery_order_check" CHECK (
        "recovery_started_at" IS NULL OR "recovery_started_at" >= "observed_start_at"
    ),
    CONSTRAINT "incidents_resolution_order_check" CHECK (
        "resolved_at" IS NULL OR (
            "recovery_started_at" IS NOT NULL AND "resolved_at" >= "recovery_started_at"
        )
    )
);

CREATE TABLE "incident_events" (
    "id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "type" "IncidentEventType" NOT NULL,
    "actor_id" UUID,
    "visibility" "IncidentVisibility" NOT NULL DEFAULT 'PRIVATE',
    "text" VARCHAR(2000),
    "sequence" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "incident_events_sequence_check" CHECK ("sequence" >= 1),
    CONSTRAINT "incident_events_text_check" CHECK ("text" IS NULL OR char_length("text") >= 1)
);

CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "actor_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "resource_type" VARCHAR(64) NOT NULL,
    "resource_id" UUID NOT NULL,
    "changed_fields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "request_id" VARCHAR(128) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "audit_logs_action_check" CHECK (char_length("action") BETWEEN 1 AND 100),
    CONSTRAINT "audit_logs_resource_type_check" CHECK (char_length("resource_type") BETWEEN 1 AND 64),
    CONSTRAINT "audit_logs_request_id_check" CHECK (char_length("request_id") BETWEEN 1 AND 128)
);

CREATE UNIQUE INDEX "incidents_monitor_id_id_key" ON "incidents"("monitor_id", "id");
CREATE UNIQUE INDEX "incidents_one_unresolved_per_monitor_key"
ON "incidents"("monitor_id") WHERE "resolved_at" IS NULL;
CREATE INDEX "incidents_workspace_detected_idx" ON "incidents"("workspace_id", "detected_at" DESC);
CREATE UNIQUE INDEX "incident_events_incident_sequence_key" ON "incident_events"("incident_id", "sequence");
CREATE INDEX "audit_logs_workspace_created_idx" ON "audit_logs"("workspace_id", "created_at" DESC);
CREATE INDEX "audit_logs_request_id_idx" ON "audit_logs"("request_id");

ALTER TABLE "incidents"
ADD CONSTRAINT "incidents_monitor_tenant_fkey"
FOREIGN KEY ("workspace_id", "monitor_id") REFERENCES "monitors"("workspace_id", "id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "incidents"
ADD CONSTRAINT "incidents_acknowledged_by_fkey"
FOREIGN KEY ("acknowledged_by_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "incident_events"
ADD CONSTRAINT "incident_events_incident_id_fkey"
FOREIGN KEY ("incident_id") REFERENCES "incidents"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "incident_events"
ADD CONSTRAINT "incident_events_actor_id_fkey"
FOREIGN KEY ("actor_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "audit_logs"
ADD CONSTRAINT "audit_logs_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "audit_logs"
ADD CONSTRAINT "audit_logs_actor_id_fkey"
FOREIGN KEY ("actor_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "monitor_state"
ADD CONSTRAINT "monitor_state_active_incident_fkey"
FOREIGN KEY ("monitor_id", "active_incident_id") REFERENCES "incidents"("monitor_id", "id")
ON DELETE RESTRICT ON UPDATE CASCADE;
