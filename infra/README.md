# Local development services

PW-009 provides PostgreSQL, Redis and Mailpit through the root `compose.yaml`. Applications still run on the host using their existing pnpm commands. Application database/queue/email clients, schema migrations and seed data belong to later checklist steps.

## Start and stop

Requires Docker Engine or Docker Desktop, a working Compose plugin and permission to access the Docker daemon. Run from the repository root:

```sh
corepack pnpm infra:up
corepack pnpm infra:status
```

`infra:up` downloads the pinned images and waits up to 120 seconds for all three health checks. It exits unsuccessfully if startup/readiness fails. A first image download can take additional time before the health wait begins.

```sh
corepack pnpm infra:logs
corepack pnpm infra:down
```

Logs show the last 100 lines per service. `infra:down` stops/removes this project's containers and bridge network, retaining named data volumes for the next startup. The project name is `pulsewatch`; it uses no fixed `container_name` or external volume names.

## Connection settings

All published ports bind to **127.0.0.1**, for local development only.

| Service        | Host applications                              | Other containers on the Compose network |
| -------------- | ---------------------------------------------- | --------------------------------------- |
| PostgreSQL     | `127.0.0.1:5432`, database/user `pulsewatch`   | `postgres:5432`                         |
| Redis          | `redis://127.0.0.1:6379/0`                     | `redis://redis:6379/0`                  |
| SMTP sink      | `127.0.0.1:1025`, no authentication/TLS        | `mailpit:1025`                          |
| Mailpit UI/API | [http://127.0.0.1:8025](http://127.0.0.1:8025) | `http://mailpit:8025`                   |

The development PostgreSQL password defaults to the literal placeholder `replace-with-local-password`, matching `apps/api/.env.example`. The default host connection string is:

```text
postgresql://pulsewatch:replace-with-local-password@127.0.0.1:5432/pulsewatch
```

Copy the API/web templates as described in the root README. Application variables come from their app files; Docker Compose variables come from the invoking shell or its own root `.env` handling. Compose does not read `apps/api/.env` automatically. SMTP settings are documented for future email integration; the current API does not send email.

| Compose override               | Default                       |
| ------------------------------ | ----------------------------- |
| `PULSEWATCH_POSTGRES_PORT`     | `5432`                        |
| `PULSEWATCH_REDIS_PORT`        | `6379`                        |
| `PULSEWATCH_SMTP_PORT`         | `1025`                        |
| `PULSEWATCH_MAILPIT_HTTP_PORT` | `8025`                        |
| `PULSEWATCH_POSTGRES_PASSWORD` | `replace-with-local-password` |

For example, if another local PostgreSQL uses port 5432:

```sh
PULSEWATCH_POSTGRES_PORT=5433 corepack pnpm infra:up
```

Update the API `DATABASE_URL` to use the same port/password when overriding. URL-encode special password characters in connection strings. PostgreSQL initialization variables only set credentials on an empty data volume; changing the environment variable does not change an existing database password. Preserve existing data and change credentials through SQL when needed.

## Images, storage and readiness

- PostgreSQL **18.7**, Alpine 3.24, with a named volume at `/var/lib/postgresql` (the correct mount for PostgreSQL 18). Its health check makes an authenticated TCP `SELECT 1` against the configured database, rather than merely checking an open port.
- Redis **8.10.3**, Alpine image, with a named `/data` volume, append-only persistence, `appendfsync everysec` and `maxmemory-policy noeviction` for future BullMQ use. Health uses `redis-cli ping`.
- Mailpit **1.34.0**, with a named SQLite volume, a 500-message retention cap and its native `readyz` health command. Automatic version checking is disabled. SMTP captures messages locally; no relay/forwarding configuration is supplied.

Image release tags and registry digests are pinned in Compose; update both deliberately when upgrading. Local volumes are `pulsewatch_postgres-data`, `pulsewatch_redis-data` and `pulsewatch_mailpit-data`. Development PostgreSQL uses its bootstrap superuser and Redis/Mailpit have no local authentication. These settings are not production credential/network configuration. The Compose services share an explicitly internal `infrastructure` bridge with no external route, while loopback-published ports remain available to host-run development processes. This local boundary is not production proof; required deployment controls are defined in [`probe-egress-policy.md`](probe-egress-policy.md).

## Metrics dashboard

[`dashboards/`](dashboards/) holds checked-in monitoring definitions for the API's restricted `/metrics` endpoint (Prometheus text exposition, see `apps/api/src/health`): a `pulsewatch-overview.json` Grafana dashboard covering scheduler, outbox, probe, database, notification and HTTP route health; a `prometheus.yml` scrape config; and `alert-rules.yml` defining alert-worthy *sustained* failure conditions (each gated by a `for:` duration so a single bad sample never pages anyone). No Prometheus/Grafana service runs in local dev — these files are the source of truth for standing up monitoring against a running deployment, not something `infra:up` starts today.

## Verify or troubleshoot

```sh
docker compose config --quiet
docker compose ps
docker compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -tAc "SELECT current_database(), current_user, 1"'
docker compose exec -T redis redis-cli ping
docker compose exec -T redis redis-cli CONFIG GET appendonly maxmemory-policy
docker compose exec -T mailpit /mailpit readyz
```

Expect all services healthy, SQL output `pulsewatch|pulsewatch|1`, Redis `PONG`, appendonly `yes` and policy `noeviction`. Open the Mailpit UI to inspect captured development email; use synthetic recipients such as `local-sink@pulsewatch.invalid`.

For a host TCP check with PostgreSQL CLI installed:

```sh
PGPASSWORD=replace-with-local-password psql -h 127.0.0.1 -p 5432 -U pulsewatch -d pulsewatch -v ON_ERROR_STOP=1 -tAc 'SELECT 1'
```

Container health alone does not verify host port publication. PW-009 also exercised host SQL/Redis connections, SMTP acceptance and Mailpit API/UI reads. The exact evidence and Docker/image versions are recorded in `docs/implementation-log.md`.

If startup fails, inspect `infra:status`/`infra:logs` for the specific service, ensure Docker is running and check port conflicts. Use the documented overrides instead of stopping unrelated services. Data volumes survive normal teardown; PostgreSQL major-version changes require a migration/backup procedure rather than pointing a new major at old data.

Sources: [PostgreSQL official image](https://hub.docker.com/_/postgres), [Redis 8.10.3 release](https://github.com/redis/redis/releases/tag/8.10.3), [Mailpit Docker setup](https://mailpit.axllent.org/docs/install/docker/) and [Mailpit 1.34.0 release](https://github.com/axllent/mailpit/releases/tag/v1.34.0).
