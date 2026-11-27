CREATE TYPE "CheckFailureCategory" AS ENUM (
    'ENDPOINT',
    'BLOCKED_TARGET',
    'WORKER',
    'LOCAL_INFRASTRUCTURE'
);

ALTER TABLE "check_results"
ADD COLUMN "failure_category" "CheckFailureCategory";
