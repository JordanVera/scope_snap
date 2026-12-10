# Testing

**Status:** Vitest covers permission policy, procedure access, and Postgres tenant isolation for projects. Playwright, Maestro, and AI evaluations are planned. Physical device tests are mandatory later and are not replaced by a simulator.

## Now

```bash
pnpm test
pnpm lint
pnpm typecheck
pnpm boundaries
```

Policy tests deny `estimate:view_financials` to a field technician and allow it to an owner. Procedure tests call the router with an empty session and expect `UNAUTHORIZED`. They also call it with a membership fixture and expect the stored role, without Clerk and without a database.

Company procedures reject a missing membership with `PRECONDITION_FAILED` and reject project creation from a viewer or field technician with `FORBIDDEN`. An estimator reaches the tenant lookup. Postgres tests create two companies and assert the second cannot read the first company’s project, that a property cannot reference another company’s customer, and that an area cycle is rejected.

`pnpm boundaries` fails if `apps/mobile` value-imports `@scopesnap/api` or imports `@scopesnap/db`.

## Phase 1 manual checks

- `pnpm dev:web` serves the marketing shell.
- `pnpm dev:mobile` serves the tab shell, and Uniwind classes change the screen (charcoal background, electric-blue button).
- `pnpm db:migrate` applies the tenancy migration.
- With Clerk keys, web sign-in completes and the phone can obtain a session token.
- Without a session, `session.current` is rejected.
- With keys absent, sign-in is reported as not configured. That check is then unmet, not mocked.

## Later

- Unit: money, markup versus margin, tax, optional items, sync ordering, AI schema rejection, estimate transitions.
- Integration: tRPC against Postgres, cross-tenant reads, upload authorization, proposal immutability, Jobber idempotency. External providers mocked.
- Playwright: onboarding, project create, price book, estimate edit, publish, customer approval, forbidden access.
- Maestro: sign-in, project, walkthrough, offline restart, sync, estimate review.
- Devices: camera, microphone, large video, offline, interruptions, low storage, playback. Simulator camera is not enough.
- AI fixtures: completeness, duplicates, unsupported quantities, match accuracy, evidence links, questions, contractor intent.

Do not claim a test passed unless it was executed.
