# Development

**Status:** Commands below match the repository through Phase 4. `pnpm dev` starts web, mobile, and the Trigger.dev worker. The worker is not deployed.

## Install and run

```bash
pnpm install
cp .env.example .env
docker compose up -d
pnpm db:generate
pnpm db:migrate
pnpm dev
```

Web: http://localhost:3000

Mobile: Expo prints a dev-server URL. Camera, microphone, and SQLite durability need a development build. Verify recording with `expo run:ios` or `expo run:android`. Expo Go shows that the camera is unavailable. It is enough to check Uniwind on the shell screens only. A simulator recording is not proof.

The worker needs `TRIGGER_SECRET_KEY` and a logged-in Trigger.dev CLI (`pnpm --filter @scopesnap/worker exec trigger login`). Without a running worker, uploaded files stay queued and the estimate stays on Preparing media.

## Clerk

Live sign-in needs `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` from the same Clerk instance. Organizations must be enabled, with roles that map to owner, administrator, estimator, field technician, and viewer.

If those keys are empty, both apps show a configuration notice. They do not pretend you are signed in. Protected tRPC calls return unauthorized.

The webhook signing secret `CLERK_WEBHOOK_SIGNING_SECRET` keeps later Clerk changes in sync. A signed-in request also copies the active organization membership into Postgres when that row is missing, so the first workspace or capture call does not wait for a webhook. Seed clerk ids are fictional and do not match a live account.

## Database

Postgres 16 from `docker-compose.yml`. User, password, and database name are `scopesnap`, published on localhost port 5432. This is a development credential stored in compose and `.env.example`, not a production secret. If port 5432 is already a local Postgres, create that same role and database there and skip Compose. Do not point Compose at a second copy while 5432 is taken.

```bash
pnpm db:generate
pnpm db:migrate
pnpm db:seed
```

`db:migrate` uses `DIRECT_URL`. The app runtime uses `DATABASE_URL`. Locally they are the same. On Neon they will differ (direct versus pooled).

## Quality

```bash
pnpm lint
pnpm typecheck
pnpm test
```

## Package boundaries

Mobile source may import `@scopesnap/domain`, `@scopesnap/validators`, `@scopesnap/design-tokens`, and `@scopesnap/ui-native`. It may `import type` from `@scopesnap/api`. It must not import `@scopesnap/db`, `@scopesnap/storage`, or value-import the API package. `pnpm boundaries` checks the phone sources.

## What is mocked

Nothing silently replaces a live integration. Storage tests use an in-memory client named `fake`. The app throws when `S3_*` is empty and does not mark an upload complete. Trigger.dev is not called when `TRIGGER_SECRET_KEY` is empty. AI and Jobber are absent. Clerk without keys is an explicit unconfigured state.
