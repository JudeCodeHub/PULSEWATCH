CREATE UNIQUE INDEX "memberships_one_owner_per_workspace_key"
ON "memberships"("workspace_id")
WHERE "role" = 'OWNER';
