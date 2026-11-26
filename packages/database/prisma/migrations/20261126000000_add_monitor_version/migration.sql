ALTER TABLE "monitors"
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
ADD CONSTRAINT "monitors_version_check" CHECK ("version" >= 1);
