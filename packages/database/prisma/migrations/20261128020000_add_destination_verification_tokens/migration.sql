CREATE TABLE "destination_verification_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "destination_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "destination_verification_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "destination_verification_tokens_hash_key"
ON "destination_verification_tokens"("token_hash");

CREATE INDEX "destination_verification_tokens_destination_expiry_idx"
ON "destination_verification_tokens"("destination_id", "expires_at");

ALTER TABLE "destination_verification_tokens"
ADD CONSTRAINT "destination_verification_tokens_destination_workspace_fkey"
FOREIGN KEY ("workspace_id", "destination_id")
REFERENCES "alert_destinations"("workspace_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE;
