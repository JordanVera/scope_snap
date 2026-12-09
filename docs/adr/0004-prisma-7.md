# ADR 0004 — Prisma ORM 7 and Postgres

**Status:** Accepted. The client, schema, and first migration are part of Phase 1.

## Decision

Use Prisma ORM 7 with the `prisma-client` generator and `@prisma/adapter-pg`. Configure the URL in `prisma.config.ts`. Do not use Drizzle for the server database. Do not run Prisma on the phone.

## Why

Prisma 7 is the current ORM line. Driver adapters are required. The phone has no Prisma React Native runtime anymore, so local data is `expo-sqlite` when capture is built.

## Consequences

`DATABASE_URL` is for the running app. `DIRECT_URL` is for migrations. Locally they match. On Neon the migration URL is the direct host and the app URL is pooled. The generated client stays inside `packages/db` and is gitignored.
