CREATE TABLE "status_pages" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "slug" VARCHAR(63) NOT NULL,
  "title" VARCHAR(100) NOT NULL,
  "description" VARCHAR(2000) NOT NULL,
  "published_at" TIMESTAMPTZ(6),
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "status_pages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "status_pages_workspace_fkey"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "status_pages_slug_format_check"
    CHECK ("slug" ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

CREATE UNIQUE INDEX "status_pages_slug_key" ON "status_pages"("slug");
CREATE UNIQUE INDEX "status_pages_workspace_id_id_key"
  ON "status_pages"("workspace_id", "id");
CREATE INDEX "status_pages_workspace_created_idx"
  ON "status_pages"("workspace_id", "created_at");

CREATE TABLE "status_components" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "page_id" UUID NOT NULL,
  "monitor_id" UUID NOT NULL,
  "public_name" VARCHAR(100) NOT NULL,
  "position" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "status_components_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "status_components_position_check" CHECK ("position" >= 0),
  CONSTRAINT "status_components_page_fkey"
    FOREIGN KEY ("workspace_id", "page_id")
    REFERENCES "status_pages"("workspace_id", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "status_components_monitor_fkey"
    FOREIGN KEY ("workspace_id", "monitor_id")
    REFERENCES "monitors"("workspace_id", "id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "status_components_page_monitor_key"
  ON "status_components"("page_id", "monitor_id");
CREATE UNIQUE INDEX "status_components_page_position_key"
  ON "status_components"("page_id", "position");
CREATE INDEX "status_components_workspace_monitor_idx"
  ON "status_components"("workspace_id", "monitor_id");
