DROP INDEX IF EXISTS "notification_deliveries_status_retry_idx";

ALTER TABLE "notification_deliveries"
  ADD COLUMN "claim_token" UUID,
  ADD COLUMN "claimed_at" TIMESTAMPTZ(6),
  ADD COLUMN "claim_expires_at" TIMESTAMPTZ(6);

CREATE UNIQUE INDEX "notification_deliveries_claim_token_key"
  ON "notification_deliveries"("claim_token");

CREATE INDEX "notification_deliveries_status_retry_idx"
  ON "notification_deliveries"("status", "next_attempt_at", "claim_expires_at");
