ALTER TABLE "notification_deliveries"
  ADD COLUMN "coalesced_event_id" UUID;

ALTER TABLE "notification_deliveries"
  ADD CONSTRAINT "notification_deliveries_coalesced_event_fkey"
  FOREIGN KEY ("workspace_id", "coalesced_event_id")
  REFERENCES "notification_events"("workspace_id", "id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

CREATE INDEX "notification_deliveries_coalesced_event_idx"
  ON "notification_deliveries"("workspace_id", "coalesced_event_id");
