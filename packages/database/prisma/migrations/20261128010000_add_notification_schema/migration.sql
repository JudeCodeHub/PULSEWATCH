CREATE TYPE "AlertDestinationType" AS ENUM ('EMAIL', 'WEBHOOK');
CREATE TYPE "NotificationEventType" AS ENUM ('INCIDENT_OPENED', 'INCIDENT_RESOLVED');
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'RETRYING', 'SUCCEEDED', 'FAILED', 'SUPPRESSED');
CREATE TYPE "DeliveryAttemptOutcome" AS ENUM ('SUCCEEDED', 'RETRYABLE_FAILURE', 'PERMANENT_FAILURE');

CREATE UNIQUE INDEX "incidents_workspace_id_id_key"
ON "incidents"("workspace_id", "id");

CREATE TABLE "alert_destinations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "type" "AlertDestinationType" NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "encrypted_config" BYTEA NOT NULL,
    "key_version" INTEGER NOT NULL,
    "verified_at" TIMESTAMPTZ(6),
    "enabled" BOOLEAN NOT NULL DEFAULT TRUE,
    "deleted_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "alert_destinations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "alert_subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "destination_id" UUID NOT NULL,
    "monitor_id" UUID,
    "all_monitors" BOOLEAN NOT NULL DEFAULT FALSE,
    "incident_opened" BOOLEAN NOT NULL DEFAULT TRUE,
    "incident_resolved" BOOLEAN NOT NULL DEFAULT TRUE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "alert_subscriptions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "alert_subscriptions_scope_check" CHECK (
      ("all_monitors" = TRUE AND "monitor_id" IS NULL)
      OR ("all_monitors" = FALSE AND "monitor_id" IS NOT NULL)
    ),
    CONSTRAINT "alert_subscriptions_event_selection_check" CHECK (
      "incident_opened" = TRUE OR "incident_resolved" = TRUE
    )
);

CREATE TABLE "notification_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "incident_id" UUID NOT NULL,
    "transition_sequence" INTEGER NOT NULL,
    "type" "NotificationEventType" NOT NULL,
    "payload" JSONB NOT NULL,
    "payload_version" INTEGER NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "destination_id" UUID NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "terminal_reason" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notification_deliveries_attempt_count_check" CHECK ("attempt_count" >= 0)
);

CREATE TABLE "delivery_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_id" UUID NOT NULL,
    "outcome" "DeliveryAttemptOutcome" NOT NULL,
    "attempted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "duration_ms" INTEGER NOT NULL,
    "safe_response_code" VARCHAR(64),
    "provider_reference" VARCHAR(255),
    CONSTRAINT "delivery_attempts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "delivery_attempts_duration_check" CHECK ("duration_ms" >= 0)
);

CREATE UNIQUE INDEX "alert_destinations_workspace_id_id_key" ON "alert_destinations"("workspace_id", "id");
CREATE INDEX "alert_destinations_workspace_enabled_idx" ON "alert_destinations"("workspace_id", "enabled", "type");
CREATE UNIQUE INDEX "alert_subscriptions_destination_monitor_key" ON "alert_subscriptions"("destination_id", "monitor_id");
CREATE UNIQUE INDEX "alert_subscriptions_all_monitors_key" ON "alert_subscriptions"("destination_id") WHERE "all_monitors" = TRUE;
CREATE INDEX "alert_subscriptions_workspace_monitor_idx" ON "alert_subscriptions"("workspace_id", "monitor_id");
CREATE UNIQUE INDEX "notification_events_incident_sequence_key" ON "notification_events"("incident_id", "transition_sequence");
CREATE UNIQUE INDEX "notification_events_workspace_id_id_key" ON "notification_events"("workspace_id", "id");
CREATE INDEX "notification_events_workspace_occurred_idx" ON "notification_events"("workspace_id", "occurred_at" DESC);
CREATE UNIQUE INDEX "notification_deliveries_event_destination_key" ON "notification_deliveries"("event_id", "destination_id");
CREATE INDEX "notification_deliveries_status_retry_idx" ON "notification_deliveries"("status", "next_attempt_at");
CREATE INDEX "delivery_attempts_delivery_attempted_idx" ON "delivery_attempts"("delivery_id", "attempted_at");

ALTER TABLE "alert_destinations" ADD CONSTRAINT "alert_destinations_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "alert_subscriptions" ADD CONSTRAINT "alert_subscriptions_destination_workspace_fkey"
FOREIGN KEY ("workspace_id", "destination_id") REFERENCES "alert_destinations"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "alert_subscriptions" ADD CONSTRAINT "alert_subscriptions_monitor_workspace_fkey"
FOREIGN KEY ("workspace_id", "monitor_id") REFERENCES "monitors"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_incident_workspace_fkey"
FOREIGN KEY ("workspace_id", "incident_id") REFERENCES "incidents"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_event_workspace_fkey"
FOREIGN KEY ("workspace_id", "event_id") REFERENCES "notification_events"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_destination_workspace_fkey"
FOREIGN KEY ("workspace_id", "destination_id") REFERENCES "alert_destinations"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_delivery_id_fkey"
FOREIGN KEY ("delivery_id") REFERENCES "notification_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
