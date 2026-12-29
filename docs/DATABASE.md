# Database

**Status:** Phase 1 tenancy, Phase 2 commercial tables, Phase 4 media, Phase 5 scope, and Phase 6 price-book and estimate tables exist in Prisma. The local development database has those migrations applied. Hosted Postgres is still planned.

PostgreSQL via Prisma ORM 7. The connection string lives in `prisma.config.ts`, not in the schema. The runtime client uses `@prisma/adapter-pg`. Local development uses Docker Compose. Hosted Postgres is planned on Neon, with a pooled URL for the app and a direct URL for migrations.

## Conventions

- Primary keys are UUIDv7 strings generated in application code. See [adr/0002-uuid-v7.md](adr/0002-uuid-v7.md).
- Company data includes `organizationId`.
- `createdAt` and `updatedAt` on mutable rows. Append-only rows have `createdAt` only.
- Money and quantities use `Decimal`. Unit amounts: precision 14 scale 4. Quantities: precision 14 scale 4. Rates stored as fractions: precision 9 scale 6. No floating point for money.
- JSON only for provider metadata, raw model payloads, and supplemental attributes.
- Archive with `archivedAt`. Do not delete financial history to hide it.
- Financial writes use a transaction. Price-book commits and estimate repricing do.

## Phase 1 tables

- `User` — internal id, unique `clerkUserId`, email, display name
- `Organization` — internal id, unique `clerkOrganizationId`, name, slug
- `OrganizationMembership` — user, organization, role. Unique `(organizationId, userId)`. Also unique `(id, organizationId)` so later rows can reference a membership inside the same tenant.
- `OrganizationSettings` — one row per organization. Currency code, measurement system (`IMPERIAL` by default, `METRIC` when chosen), and optional service-area city, region, and postal code. Unique `(id, organizationId)`.
- `AuditLog` — organization, optional actor, action, resource, JSON metadata

Roles: `OWNER`, `ADMINISTRATOR`, `ESTIMATOR`, `FIELD_TECHNICIAN`, `VIEWER`.

## Phase 2 tables

- `Customer` — display name, optional notes, `archivedAt`
- `CustomerContact` — name, optional email, phone, and label, primary flag
- `Property` — customer, site name, address, optional notes, `archivedAt`. Mobile capture writes the current job address here. `"Address to be added"` means the location was not available yet.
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

`area.local` creates a `PropertyArea` on the project’s property, using the phone’s area id. Evidence removal records which photo or video was deleted and persists cleanup work separately from the removed media. Walkthrough evidence revisions track what was submitted and what the pipeline has processed.

## Phase 5 tables

Forward migration `20261215120000_phase5_ai_scope`.

- `OrganizationAiSettings` — preset, allowlisted model ids, non-ZDR opt-in, encrypted key slots, last four characters
- `AiRun`, `AiStageRun` — one pending run per walkthrough. Stage rows checkpoint model, prompt version, and estimated cost. Stages include `RATES`
- `Transcript`, `TranscriptSegment` — revision 1 stays when a person corrects the text
- `Scope`, `ScopeSection`, `ScopeItem` — suggested, approved, rejected, or edited. Model wording is kept. A scope stores finish tier, rate locality, and regional unit rates. A scope item may store a surface used to apply room quantities
- `RoomDimension` — one row per walkthrough area. Length, width, and optional height, with per-axis origin `STATED`, `MEASURED`, or `ESTIMATED`. Unique `(organizationId, walkthroughId, areaId)`
- `ExtractedObservation`, `FollowUpQuestion`, `FollowUpAnswer`, `GapSuggestion`, `EvidenceLink`, `ScopeCheck`

## Phase 6 tables

Forward migration `20261215130000_phase6_price_book`. One open draft per estimate is a partial unique index. Prisma does not model that index.

- `PriceBook`, `PriceBookCategory`, `PriceBookItem`, `PriceBookItemVersion` — versions are append-only. Archive with `archivedAt`
- `PriceBookSynonym`, `PricingSuggestion`, `PricingFeedback` — company phrases. Feedback does not rename the item
- `EstimateTaxRule` — named class and rate fraction. `standard` and `exempt` are recognized without a row
- `Estimate`, `EstimateVersion` — `DRAFT` or `SAVED`. Totals are stored decimals. A draft stores finish tier and rate locality
- `EstimateSection`, `EstimateLineItem`, `EstimateAdjustment` — a section may store the room `areaId`. A line stores `productName` and copies the price-book version it used, or a regional or manual unit price. `rateSource` is price book, regional, manual, or unpriced. Contractor edits set `contractorEdited` so a rebuild keeps them. Unpriced amounts are null. Quantity origin may be `ESTIMATED`

## Planned entities

- Phase 7: `Proposal`, `ProposalVersion`, `ProposalAccessToken` (hash only), `ProposalRecipient`, `ProposalApproval`, `ProposalActivity`
- Phase 8: `OrganizationIntegration`, `ExternalResourceMapping`, `IntegrationSyncJob`, `IntegrationEvent`

`PropertyArea`, estimates, and proposals are not single-house assumptions. Areas nest. Published estimate and proposal versions are insert-only after publication. A price book change writes a new item version and does not rewrite snapshotted lines.

## Cross-tenant keys

A child that points at a tenant-owned parent uses both the parent id and `organizationId` in the foreign key. Both columns are unique together on the parent. A property in company A cannot store a customer id from company B.

Indexes for tenant queries lead with `organizationId`.

## Seed

`pnpm db:seed` inserts two fictional companies, sample users, and memberships. Clerk ids are placeholders prefixed so they cannot be confused with a live Clerk user. The seed does not insert price-book rows. Nothing in the seed is a market rate.
