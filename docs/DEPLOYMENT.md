# Deployment

**Status:** Planned. The apps are not deployed. This is the target layout so later work does not pick a different host by accident.

## Targets

- Web and tRPC: Vercel
- Mobile binaries: EAS
- Postgres: Neon
- Objects: Cloudflare R2, private bucket
- Jobs: Trigger.dev, separate deploy from the web app, FFmpeg extension enabled
- Errors: Sentry, when a real workflow exists
- Product analytics: PostHog, with the redaction rules in [SECURITY.md](SECURITY.md)
- Billing: Stripe later. No checkout in the MVP. Pilot access is an entitlement flag.

## Environment

Production secrets live in the host, not in the repository. The web service receives `DATABASE_URL` (pooled), `DIRECT_URL` is for migration jobs only, Clerk secret and webhook secret, and later AI, storage, Trigger, and Jobber secrets.

The Expo bundle may contain only `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` and `EXPO_PUBLIC_API_URL`.

## CI

GitHub Actions runs install, generate, lint, typecheck, and unit tests on pull requests. It does not deploy and it does not run EAS on every push.

## Migrations

Apply Prisma migrations as a release step against the direct database URL before traffic uses a schema they require. Do not run destructive migrations without an explicit decision.

## Not production

Phase 1 has no backup runbook, no retention job, and no production checklist. Do not describe an environment as production until Phase 9 says so.
