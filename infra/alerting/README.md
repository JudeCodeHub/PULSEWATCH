# Independent platform health alerting

`external-health-checks.yml` defines the synthetic checks a third-party
uptime provider (or an external cron/CI runner) should run against the
deployed platform. This is deliberately separate from
[`../dashboards/`](../README.md#metrics-dashboard), which covers internal
operational metrics gathered by scraping PulseWatch's own `/metrics`
endpoint.

The distinction matters: the dashboards in `../dashboards/` still depend
on PulseWatch's own process being up to serve `/metrics`, and on
Prometheus alerting rules that fire only once something inside the
platform reports a problem. If the platform's host, network, or every
one of its processes is down outright, nothing internal can detect or
alert on that. These checks run from outside the platform's own
infrastructure and alert through the external provider's own channel —
never through `apps/notification-worker` or the outbox — so a total
platform outage is still detected and paged.

## Setup

1. Create an account with an external synthetic-monitoring provider.
2. For each entry in `external-health-checks.yml`, create a matching
   HTTP check with that method/URL/interval/timeout/failure threshold.
3. Configure the provider's own alert channels (email/SMS/webhook) for
   each check's `alert_on` reason. Do not point these at any PulseWatch
   API endpoint or email address delivered through this platform's own
   notification pipeline.
4. Record the provider, check IDs, and on-call routing in the team's
   runbook once provisioned (out of scope for this repository).

## Why `/health/live` and `/health/ready` separately

- `/health/live` (`apps/api/src/health/health.controller.ts`) never
  touches Postgres — it only confirms the process is up and serving
  requests. A liveness failure means the process/host/network is down.
- `/health/ready` runs `SELECT 1` against Postgres with a short timeout
  and returns 503 on failure. A readiness failure with liveness still
  passing isolates the problem to the database, matching the PRD's
  "PostgreSQL unavailable → fail readiness, never fabricate success"
  requirement.
