# ScopeSnap

ScopeSnap turns a property walkthrough into a structured, editable, company-priced construction estimate.

**Capture. Estimate. Propose. Win.**

AI proposes observations, questions, and price matches. Deterministic code owns money, permissions, and published totals. A suggestion never becomes a customer charge until a person approves it.

## Status

Phase 0 (architecture), Phase 1 (monorepo foundation), Phase 2 (organizations and projects), and Phase 3 (on-phone walkthrough capture) are in this repository.

Upload, synchronization, AI scope generation, the estimating engine, proposals, and Jobber are specified and **not built**. Documents that describe them say so at the top.

## Requirements

- Node.js 20.19 or newer
- pnpm 10
- Docker, for local Postgres

## Setup

```bash
pnpm install
cp .env.example .env
docker compose up -d
pnpm db:generate
pnpm db:migrate
```

Clerk keys are required for live sign-in. Without them the apps still start, and protected API calls fail closed. Do not invent a session.

```bash
pnpm dev
```

| Command | What it does |
| --- | --- |
| `pnpm dev` | Web and mobile dev servers |
| `pnpm dev:web` | Next.js only |
| `pnpm dev:mobile` | Expo only |
| `pnpm db:generate` | Generate the Prisma client |
| `pnpm db:migrate` | Apply migrations to local Postgres |
| `pnpm db:seed` | Load fictional development organizations |
| `pnpm test` | Unit tests |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript |
| `pnpm build` | Production builds of packages and web |

## Apps

- `apps/web` — marketing shell, contractor shell, customer proposal route placeholder, tRPC entry
- `apps/mobile` — Expo Router shell with Uniwind

## Packages

Shared business rules live in `packages/`. The phone never imports Prisma, storage credentials, or integration secrets. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Documentation

Product and engineering decisions are in [docs/](docs/). Start with [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and [docs/ROADMAP.md](docs/ROADMAP.md).
