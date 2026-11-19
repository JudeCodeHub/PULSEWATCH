# PulseWatch

API monitoring and incident management using Next.js, NestJS, PostgreSQL and Redis/BullMQ. Pre-release: the initial frontend/API and local PostgreSQL, Redis and email sink run; accounts and monitoring are not implemented yet.

## Workspace setup

Use **Node.js 24.18.0** and **pnpm 10.34.9**. With nvm and Corepack installed:

```sh
nvm install
nvm use
corepack pnpm --version
corepack pnpm install --frozen-lockfile
```

For a new checkout, copy the local environment templates without overwriting existing files:

```sh
cp -n apps/api/.env.example apps/api/.env
cp -n apps/web/.env.example apps/web/.env.local
```

Review the examples before use. They contain placeholder local connection settings matching the Compose defaults; application database/queue clients are introduced in later steps. Do not commit real environment files.

Corepack reads the exact pnpm version from `package.json` and may download it on first use. If Corepack is unavailable, install Corepack or exactly pnpm 10.34.9 using your Node tooling. `pnpm install --frozen-lockfile` is equivalent when the pnpm command is available. Engine validation requires the pinned Node and pnpm versions.

Run all dependency operations from the repository root. `pnpm-workspace.yaml` includes future `apps/*` and `packages/*` projects and shares one root `pnpm-lock.yaml`. Use `pnpm --filter <package-name> add <dependency>` for an application/package, or `pnpm add -Dw <dependency>` for root development tooling. Commit lockfile changes with dependency changes; do not create npm/yarn lockfiles or run independent installs inside workspace packages.

Node 24 satisfies the published requirements for [Next.js](https://nextjs.org/docs/app/getting-started/installation), [NestJS](https://docs.nestjs.com/faq/versions) and [pnpm 10](https://pnpm.io/installation/).

## Continuous integration

GitHub Actions runs a clean workspace install, lint, typecheck, NestJS API
build and Next.js production build for every push and pull request. The job
uses the Node and pnpm versions pinned by this repository and does not require
local infrastructure or real secrets.

## Local dependencies

With Docker running, start PostgreSQL **18.7**, Redis **8.10.3** and Mailpit **1.34.0**:

```sh
corepack pnpm infra:up
corepack pnpm infra:status
```

All services must become healthy. Host ports are loopback-only: PostgreSQL `5432`, Redis `6379`, SMTP `1025`, Mailpit UI [http://127.0.0.1:8025](http://127.0.0.1:8025). The API template matches default database/queue settings. `infra:down` stops the services while retaining their data volumes. See [local infrastructure setup](infra/README.md) for credentials, overrides, health checks and troubleshooting. Application database clients and email delivery are subsequent work.

## Database migrations

Prisma **7.10.1** owns the PostgreSQL schema and migrations in
`packages/database`. Start PostgreSQL, then apply every committed migration:

```sh
corepack pnpm infra:up
DATABASE_URL=postgresql://pulsewatch:replace-with-local-password@127.0.0.1:5432/pulsewatch corepack pnpm db:migrate
```

The command is safe to repeat and is also the deployment command. Create and
review migration SQL during later schema steps; never edit an already-applied
migration. The initial migration only establishes migration history because
domain tables begin in PW-012.

## Frontend

`apps/web` uses the App Router with Next.js **16.4.6**, React/React DOM **19.3.1** and TypeScript **5.9.3**. Development types are pinned to `@types/node` **24.19.2**, `@types/react` **19.3.0** and `@types/react-dom` **19.2.3**. The initial page clearly identifies the product as in development; it does not simulate monitoring results or provide unfinished account actions.

```sh
corepack pnpm dev:web
# Open http://localhost:3000
```

For a local production build and server:

```sh
corepack pnpm build:web
corepack pnpm start:web
```

Stop servers with Ctrl+C. The page uses system fonts and local CSS, so building requires no external font service or backend credentials. Tailwind and shared UI primitives remain for later implementation steps; there is no frontend test command yet. `next build` includes TypeScript validation. Next.js regenerates the ignored `next-env.d.ts` file when it starts or builds.

## API

`apps/api` uses NestJS **12.5.1** (common/core/platform-express), Nest CLI **12.0.13**, TypeScript **6.0.3**, `@types/node` **24.19.2**, `reflect-metadata` **0.2.2** and RxJS **7.8.2**. It uses native ESM with NodeNext resolution and decorator metadata, following the [NestJS 12 migration guidance](https://docs.nestjs.com/migration-guide). The frontend retains its own TypeScript version.

```sh
corepack pnpm dev:api
# Watch mode; defaults to http://127.0.0.1:3001/api/v1
```

For a compiled production process and the HTTP smoke test:

```sh
corepack pnpm build:api
corepack pnpm --filter @pulsewatch/api test:smoke
corepack pnpm start:api
```

`GET /api/v1` returns `{"name":"PulseWatch API","version":"v1"}`. This is API identity metadata; it does not report dependency readiness or monitoring health. Unsupported and unimplemented routes return 404. `PORT` defaults to `3001` and must be an integer from 1 through 65535; `HOST` defaults to `127.0.0.1`. For example, `PORT=3002 corepack pnpm dev:api` changes the port. Stop processes with Ctrl+C. The smoke test binds an ephemeral loopback port and closes it afterward.

Database/Redis connections, authentication, standardized error envelopes, frontend API integration and operational health probes remain later checklist work. API startup now requires valid connection settings but does not connect to those services or claim readiness. Cross-origin access is not enabled.

## Shared packages

Both applications depend on `@pulsewatch/config` and `@pulsewatch/contracts` through `workspace:*` links:

- The root `packages/config` entry exports browser-safe `PRODUCT_NAME`, `API_VERSION` and `API_PREFIX` constants. It must not export credentials, read server environment variables or import application/framework modules. Server environment validation is isolated in `@pulsewatch/config/server`, whose browser export is blocked.
- `packages/contracts` exports `ProductIdentity` and `ApiInformation` types for the existing product/API metadata. Consumers use `import type`; these definitions introduce no runtime validation or business rules. Future API client generation remains later work.

Both packages are private ESM packages, built with TypeScript **5.9.3**, with compiled JavaScript and declaration exports in ignored `dist/` directories. Neither has runtime dependencies. The dependency direction is applications → shared packages; shared packages must not import applications.

```sh
corepack pnpm build:shared
```

App build and development commands automatically build shared packages first, including when invoked through `pnpm --filter`. Production start commands expect a completed build. After editing shared sources during development, rerun `build:shared` and restart the affected app; continuous shared-package watching is not configured. No raw TypeScript runtime loader or extra Next.js transpilation configuration is required.

## TypeScript checks

From the repository root:

```sh
corepack pnpm typecheck
```

This builds shared packages so their declaration exports are available, then runs `typecheck` in both applications and both shared packages. The web check runs `next typegen` before `tsc --noEmit`, generating route declarations and `next-env.d.ts` without requiring a prior Next.js build. The API and shared-package checks use `tsc --noEmit`. Any failed compilation/check fails the root command. Shared outputs and Next.js generated types/build metadata remain ignored.

All four projects extend `tsconfig.base.json`: strict mode (including null and implicit-any checks), checked indexed access, exact optional properties, explicit override checks, switch fallthrough checks, consistent filename casing and no emit on errors. Framework-specific module resolution and decorator options remain local; the existing TypeScript versions are unchanged.

To check one package after building shared declarations, run `corepack pnpm --filter @pulsewatch/api typecheck`, replacing the package name as needed. The scope is TypeScript application/package source and generated Next.js route types; JavaScript smoke tests are executed separately. Type checks do not validate runtime inputs, dependency availability or product behavior.

## Linting and formatting

Run from the repository root:

```sh
corepack pnpm lint
corepack pnpm format:check
```

To apply available lint fixes or format source/configuration files:

```sh
corepack pnpm lint:fix
corepack pnpm format
```

ESLint **10.15.0** uses root `eslint.config.mjs`: JavaScript recommended rules for scripts/tests, TypeScript recommended rules and type-only imports for apps/packages, and Next.js Core Web Vitals/React/accessibility rules scoped to `apps/web`. React version settings come from the web manifest. Both lint commands fail on warnings as well as errors. Type-aware compiler checks remain the separate `typecheck` command.

Pinned lint dependencies are `@eslint/js` **10.0.1**, `eslint-config-next` **16.4.6**, `typescript-eslint` **8.73.0**, `globals` **17.14.0** and root TypeScript **6.0.3**. Application compiler pins remain unchanged. Some transitive Next.js plugins still declare peer ranges ending at ESLint 9; pnpm reports these known upstream range warnings despite the installed Next.js guidance supporting ESLint 10. The configured rules have been exercised with ESLint 10; no peer overrides or lint bypasses are configured.

Prettier **3.10.1** owns formatting via `.prettierrc.json` (two spaces, double quotes, semicolons, trailing commas, 80 columns and LF). It formats supported source, JSON, YAML, CSS and the README. ESLint does not add competing style rules. `.prettierignore`, ESLint global ignores and the existing Git policy exclude generated output/dependencies; generated `pnpm-lock.yaml` and local tool metadata are not reformatted. The existing ignored `docs/` directory is excluded from bulk formatting. A second `format` run should leave file contents unchanged.

## Environment configuration

The API loads `apps/api/.env` using Node's built-in environment-file loader before validation; existing process variables take precedence, and a missing file is allowed if values are supplied by the process environment. Other read failures stop startup. No root environment file or API `.env.local` file is loaded. Next.js uses its normal `apps/web/.env*` loading rules.

| Setting        | Process                 | Required/default          | Validation                                                                                                                        |
| -------------- | ----------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | API                     | Required                  | `postgres:`/`postgresql:` URL with a hostname and database name.                                                                  |
| `REDIS_URL`    | API                     | Required                  | `redis:`/`rediss:` URL with hostname and optional nonnegative database index.                                                     |
| `HOST`         | API                     | `127.0.0.1`               | Hostname or IP address, without a URL scheme/credentials.                                                                         |
| `PORT`         | API                     | `3001`                    | Decimal integer from 1 to 65535.                                                                                                  |
| `NODE_ENV`     | API/web                 | `development` when absent | `development`, `test` or `production`; let Next.js set its own mode.                                                              |
| `WEB_ORIGIN`   | Web build/start/typegen | Required                  | HTTP/HTTPS origin only, without credentials, path, query or fragment. Used as the metadata base. Use HTTPS for a real deployment. |

Validation runs before the API creates its Nest application and when Next.js loads its configuration. Invalid/missing values produce field-name/rule errors without echoing submitted values, URL credentials or parser causes. Validation checks configuration shape only; it does not establish connectivity or dependency readiness. Future workers, email delivery and secret encryption will add their own required settings with their implementation steps.

`@pulsewatch/config/server` exports validation functions that accept explicit environment objects; it never reads global environment variables on import and is not re-exported from public constants. Only server code may import it. Never use `NEXT_PUBLIC_` for database URLs, queue credentials or encryption/session secrets, and never place them in Next.js's `env` configuration.

Run configuration validation tests with:

```sh
corepack pnpm test:config
```

Web builds and root typechecks require `WEB_ORIGIN` from the copied template or process environment. For example, without creating local files:

```sh
WEB_ORIGIN=http://localhost:3000 corepack pnpm typecheck
WEB_ORIGIN=http://localhost:3000 corepack pnpm build:web
```

The examples use no real credentials. Replace the database password when configuring local services; use separately managed production secrets. Do not log the returned API configuration object because it contains connection strings.

## Implementation references

- [Product requirements](docs/PulseWatch-PRD.md)
- [250-step checklist](docs/PulseWatch-250-Step-Checklist.md)
- [Release-one scope](docs/implementation-scope.md)
- [Architecture decisions](docs/architecture-decisions.md)
- [Implementation log](docs/implementation-log.md)

The existing `.gitignore` excludes `/docs/`; these local documents are not currently tracked. Preserve that policy unless intentionally changed during review.
