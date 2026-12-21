# Architecture

**Status:** Package boundaries, tenancy, the company API, Phase 4 media, Phase 5 scope, and Phase 6 estimating are implemented. Packages named for later phases are not created until that phase has real code.

## Shape

pnpm workspaces and Turborepo. One lockfile.

| Path | Responsibility | Status |
| --- | --- | --- |
| `apps/mobile` | Expo Router field app | Capture, local playback, and sync |
| `apps/web` | Marketing shell, contractor workspace, proposal route, HTTP edges | Projects, scope review, price book, and estimates |
| `apps/worker` | Trigger.dev media, scope, and estimate-draft tasks | Code only. Not deployed |
| `packages/config` | TypeScript, ESLint, Prettier | Built |
| `packages/design-tokens` | Shared color and type tokens | Built |
| `packages/domain` | IDs, roles, lifecycles, entitlements | Built for Phase 1 types |
| `packages/auth` | Permission policies. No database access | Built |
| `packages/validators` | Zod contracts, decimal strings | Built |
| `packages/db` | Prisma schema, client, tenant lookups | Through Phase 6 estimate tables |
| `packages/api` | tRPC routers and services | Company, project, sync, media, scope, price book, and estimates |
| `packages/ui-native` | Shared native primitives | Screen, button, and field |
| `packages/estimating` | Deterministic money and price matching | Built. No Prisma or model client |
| `packages/ai` | Catalog, prompts, mock, gateway adapter | Built. Live gateway call not run |
| `packages/storage` | Private R2 multipart and signed downloads | Built. Live bucket not connected |
| `packages/integrations` | Jobber and later providers | Planned, Phase 8 |
| `packages/ui-web` | Shared web components | Only if a component is reused |

## Dependency rules

- `domain` depends on nothing in this repo.
- `auth` and `validators` depend on `domain` only.
- `db` is server-only. Mobile must not import it.
- `api` may use `db`, `auth`, `validators`, `ai`, and `estimating`. It must not be value-imported by the phone. The phone may use `import type` for `AppRouter`.
- React UI is not shared between web and native.
- Financial arithmetic lives in `estimating` and does not call a model.

ESLint and `pnpm boundaries` block the mobile app from importing `@scopesnap/db`, `@scopesnap/storage`, `@scopesnap/ai`, or `@scopesnap/estimating`, and from value-importing `@scopesnap/api`. The phone receives presigned URLs and server totals only.

## Identity

Clerk is the identity provider and the organization directory. ScopeSnap stores internal UUIDv7 keys plus `clerkUserId` and `clerkOrganizationId`. Roles are mirrored into `OrganizationMembership` by the Clerk webhook. API authorization reads that row and evaluates `packages/auth`. Hiding a button is not a security boundary.

Every protected procedure checks authentication. Company procedures also require a mirrored membership, the permission for writes, and a resource in that organization. A missing or cross-tenant id is not found.

## Identifiers

Application code generates UUIDv7 before insert, on the phone or the server. Prisma does not assign IDs. Offline rows keep the same id after sync.

## Tenancy

Company-owned rows carry `organizationId`. Child rows that point at another company-owned row use a composite foreign key `(id, organizationId)` so a record cannot reference another company’s parent. See [adr/0001-composite-tenant-keys.md](adr/0001-composite-tenant-keys.md).

## API

tRPC is the first-party API. Decimals and instants cross the wire as strings. See [adr/0005-decimal-strings-on-the-api.md](adr/0005-decimal-strings-on-the-api.md).

Webhooks, OAuth callbacks, public proposals, and PDF delivery stay ordinary HTTP routes and respond as not implemented until their phase. Upload completion is `POST /api/media/uploads/[id]/complete`. It uses the Clerk session, finalizes the multipart upload, and does not proxy media bytes.

## Background work

Media probe, thumbnail, audio, and bookmark frames live in `apps/worker`, along with `ai.scope` and `estimate.draft`. Media and scope tasks run when `TRIGGER_SECRET_KEY` is set. An empty key leaves those jobs unconfigured. Estimate math still runs in the API. The worker is not deployed. See [adr/0006-trigger-dev-for-media.md](adr/0006-trigger-dev-for-media.md) and [adr/0008-ai-gateway-and-byok.md](adr/0008-ai-gateway-and-byok.md).

## Entitlements

`packages/domain` exposes a pure entitlement check. Phase 1 grants the pilot feature set to every organization in code, with no Stripe prices and no simulated checkout. Plan names are not scattered through features. Billing is planned.
