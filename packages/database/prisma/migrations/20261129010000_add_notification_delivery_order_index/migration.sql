CREATE INDEX "notification_deliveries_destination_order_idx"
  ON "notification_deliveries"(
    "workspace_id",
    "destination_id",
    "status",
    "event_id"
  );
