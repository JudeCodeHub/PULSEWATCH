# PulseWatch

API monitoring and incident management using Next.js, NestJS, PostgreSQL and Redis/BullMQ. Pre-release: the initial Next.js frontend runs; backend, monitoring and infrastructure are not implemented yet.

## Workspace setup

Use **Node.js 24.18.0** and **pnpm 10.34.9**. With nvm and Corepack installed:

```sh
nvm install
nvm use
corepack pnpm --version
corepack pnpm install --frozen-lockfile
```

Corepack reads the exact pnpm version from `package.json` and may download it on first use. If Corepack is unavailable, install Corepack or exactly pnpm 10.34.9 using your Node tooling. `pnpm install --frozen-lockfile` is equivalent when the pnpm command is available. Engine validation requires the pinned Node and pnpm versions.

Run all dependency operations from the repository root. `pnpm-workspace.yaml` includes future `apps/*` and `packages/*` projects and shares one root `pnpm-lock.yaml`. Use `pnpm --filter <package-name> add <dependency>` for an application/package, or `pnpm add -Dw <dependency>` for root development tooling. Commit lockfile changes with dependency changes; do not create npm/yarn lockfiles or run independent installs inside workspace packages.

Node 24 satisfies the published requirements for [Next.js](https://nextjs.org/docs/app/getting-started/installation), [NestJS](https://docs.nestjs.com/faq/versions) and [pnpm 10](https://pnpm.io/installation/). NestJS will be pinned during backend scaffolding.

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

Stop servers with Ctrl+C. The page uses system fonts and local CSS, so building requires no external font service or backend credentials. Tailwind, shared UI primitives, root TypeScript checks and lint/format tooling remain for later implementation steps; there is no lint/test command yet. `next build` includes TypeScript validation. Next.js regenerates the ignored `next-env.d.ts` file when it starts or builds.

## Implementation references

- [Product requirements](docs/PulseWatch-PRD.md)
- [250-step checklist](docs/PulseWatch-250-Step-Checklist.md)
- [Release-one scope](docs/implementation-scope.md)
- [Architecture decisions](docs/architecture-decisions.md)
- [Implementation log](docs/implementation-log.md)

The existing `.gitignore` excludes `/docs/`; these local documents are not currently tracked. Preserve that policy unless intentionally changed during review.
