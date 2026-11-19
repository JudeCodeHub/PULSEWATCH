CREATE TYPE "WorkspaceRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');
CREATE TYPE "InvitationRole" AS ENUM ('ADMIN', 'MEMBER');

CREATE TABLE "workspaces" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "deleting_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "memberships" (
    "workspace_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "WorkspaceRole" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("workspace_id", "user_id")
);

CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "InvitationRole" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "memberships_user_id_idx" ON "memberships"("user_id");
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");
CREATE UNIQUE INDEX "invitations_workspace_id_email_key" ON "invitations"("workspace_id", "email");

ALTER TABLE "memberships"
ADD CONSTRAINT "memberships_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "memberships"
ADD CONSTRAINT "memberships_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "invitations"
ADD CONSTRAINT "invitations_workspace_id_fkey"
FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE FUNCTION "enforce_workspace_single_owner"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    workspace_ids UUID[];
    checked_workspace_id UUID;
    owner_count INTEGER;
BEGIN
    IF TG_TABLE_NAME = 'workspaces' THEN
        workspace_ids := ARRAY[NEW.id];
    ELSIF TG_OP = 'INSERT' THEN
        workspace_ids := ARRAY[NEW.workspace_id];
    ELSIF TG_OP = 'DELETE' THEN
        workspace_ids := ARRAY[OLD.workspace_id];
    ELSIF OLD.workspace_id = NEW.workspace_id THEN
        workspace_ids := ARRAY[NEW.workspace_id];
    ELSE
        workspace_ids := ARRAY[OLD.workspace_id, NEW.workspace_id];
    END IF;

    FOREACH checked_workspace_id IN ARRAY workspace_ids LOOP
        IF EXISTS (SELECT 1 FROM "workspaces" WHERE "id" = checked_workspace_id) THEN
            SELECT COUNT(*) INTO owner_count
            FROM "memberships"
            WHERE "workspace_id" = checked_workspace_id AND "role" = 'OWNER';

            IF owner_count <> 1 THEN
                RAISE EXCEPTION 'workspace must have exactly one owner'
                    USING ERRCODE = '23514';
            END IF;
        END IF;
    END LOOP;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "workspaces_exactly_one_owner"
AFTER INSERT ON "workspaces"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "enforce_workspace_single_owner"();

CREATE CONSTRAINT TRIGGER "memberships_exactly_one_owner"
AFTER INSERT OR UPDATE OR DELETE ON "memberships"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "enforce_workspace_single_owner"();
