# Database

**Status:** Phase 1 tenancy, Phase 2 commercial tables, and Phase 4 walkthrough and media tables exist in Prisma and are migrated. Later entities below are planned and have no table yet.

PostgreSQL via Prisma ORM 7. The connection string lives in `prisma.config.ts`, not in the schema. The runtime client uses `@prisma/adapter-pg`. Local development uses Docker Compose. Hosted Postgres is planned on Neon, with a pooled URL for the app and a direct URL for migrations.

## Conventions

- Primary keys are UUIDv7 strings generated in application code. See [adr/0002-uuid-v7.md](adr/0002-uuid-v7.md).
- Company data includes `organizationId`.
- `createdAt` and `updatedAt` on mutable rows. Append-only rows have `createdAt` only.
- Money and quantities will use `Decimal`. Unit amounts: precision 14 scale 4. Quantities: precision 14 scale 4. Rates stored as fractions: precision 9 scale 6. No floating point for money.
- JSON only for provider metadata, raw model payloads, and supplemental attributes.
- Archive with `archivedAt`. Do not delete financial history to hide it.
- Financial writes use a transaction. That rule applies when estimates exist.

## Phase 1 tables

- `User` — internal id, unique `clerkUserId`, email, display name
- `Organization` — internal id, unique `clerkOrganizationId`, name, slug
- `OrganizationMembership` — user, organization, role. Unique `(organizationId, userId)`. Also unique `(id, organizationId)` so later rows can reference a membership inside the same tenant.
- `OrganizationSettings` — one row per organization. Currency code. Unique `(id, organizationId)`.
- `AuditLog` — organization, optional actor, action, resource, JSON metadata

Roles: `OWNER`, `ADMINISTRATOR`, `ESTIMATOR`, `FIELD_TECHNICIAN`, `VIEWER`.

## Phase 2 tables

- `Customer` — display name, optional notes, `archivedAt`
- `CustomerContact` — name, optional email, phone, and label, primary flag
- `Property` — customer, site name, address, optional notes, `archivedAt`
- `PropertyArea` — property, optional parent area, name, sort order, `archivedAt`
- `Project` — customer, property, name, `archivedAt`
- `ProjectAssignment` — project and membership, unique per pair
- `OrganizationBranding` — one row per organization: legal name, phone, email, website, proposal note

## Phase 4 tables

Forward migration `20261215000000_phase4_media`. Ids are the phone’s UUIDv7 values. Every company row has `organizationId` and `@@unique([id, organizationId])`. Children use that pair as the foreign key.

- `Walkthrough` — project, status `RECORDING` or `REVIEW`, start, optional end, interrupted flag
- `WalkthroughSegment` — video or voice metadata. No bytes
- `WalkthroughAreaChange` — the room label chosen on the phone. Phase 5 aligns later media to it
- `MediaAsset` — original or derived object. Private object key. Optional SHA-256 and multipart ETag. No public URL
- `MediaUpload` — multipart intent, status open, completed, or abandoned
- `Observation` — user note only. `source` is `USER`. Version starts at 1
- `Measurement` — decimal quantity, precision 14 scale 4. Units `ft`, `in`, `sq ft`, `m`, or `count`. Version starts at 1
- `EvidenceReference` — bookmark, photo, or extracted frame. This is not a scope-item link
- `ProcessingJob` — one row per asset and stage. Unique `(mediaAssetId, stage)`
- `SyncReceipt` — unique `(organizationId, idempotencyKey)` so a duplicate delivery returns the existing row

`area.local` creates a `PropertyArea` on the project’s property, using the phone’s area id. There is no purge job. Local media stays until the user clears storage.

## Planned entities

Introduced by migration in the phase that needs them.

- Phase 5: `Transcript`, `TranscriptSegment`, `Scope`, `ScopeSection`, `ScopeItem`, `ScopeItemEvidence`, `FollowUpQuestion`, `FollowUpAnswer`
- Phase 6: `PriceBook`, `PriceBookCategory`, `PriceBookItem`, `PriceBookItemVersion`, `PricingSuggestion`, `PricingFeedback`, `Estimate`, `EstimateVersion`, `EstimateSection`, `EstimateLineItem`, `EstimateAdjustment`, `EstimateTaxRule`
- Phase 7: `Proposal`, `ProposalVersion`, `ProposalAccessToken` (hash only), `ProposalRecipient`, `ProposalApproval`, `ProposalActivity`
- Phase 8: `OrganizationIntegration`, `ExternalResourceMapping`, `IntegrationSyncJob`, `IntegrationEvent`

`PropertyArea`, estimates, and proposals are not single-house assumptions. Areas nest. Published estimate and proposal versions are insert-only after publication. A price book change writes a new item version and does not rewrite snapshotted lines.

## Cross-tenant keys

A child that points at a tenant-owned parent uses both the parent id and `organizationId` in the foreign key. Both columns are unique together on the parent. A property in company A cannot store a customer id from company B.

Indexes for tenant queries lead with `organizationId`.

## Seed

`pnpm db:seed` inserts two fictional companies, sample users, and memberships. Clerk ids are placeholders prefixed so they cannot be confused with a live Clerk user. Prices are not seeded because the price book does not exist yet. Nothing in the seed is a market rate.
