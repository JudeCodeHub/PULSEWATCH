# PulseWatch

API monitoring and incident management using Next.js, NestJS, PostgreSQL and Redis/BullMQ. Pre-release: workspace tooling only; applications and infrastructure are not implemented yet.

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

Node 24 satisfies the published requirements for [Next.js](https://nextjs.org/docs/app/getting-started/installation), [NestJS](https://docs.nestjs.com/faq/versions) and [pnpm 10](https://pnpm.io/installation/). Framework versions will be pinned during their scaffolding steps, then verified against this runtime. No build, development or test scripts exist until those capabilities are implemented.

## Implementation references

- [Product requirements](docs/PulseWatch-PRD.md)
- [250-step checklist](docs/PulseWatch-250-Step-Checklist.md)
- [Release-one scope](docs/implementation-scope.md)
- [Architecture decisions](docs/architecture-decisions.md)
- [Implementation log](docs/implementation-log.md)

The existing `.gitignore` excludes `/docs/`; these local documents are not currently tracked. Preserve that policy unless intentionally changed during review.
