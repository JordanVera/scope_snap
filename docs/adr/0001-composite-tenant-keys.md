# ADR 0001 — Composite tenant foreign keys

**Status:** Accepted. The pattern is documented and the Phase 1 membership and settings tables carry `(id, organizationId)` uniqueness. Child business tables that use the composite foreign key are not created yet.

## Decision

Every company-owned row includes `organizationId`. When a row points at another company-owned row, the foreign key is `(parentId, organizationId)` and the parent has `@@unique([id, organizationId])`.

Organization is the tenant root. Its primary key is the organization id. Users are global and are not organization-owned, because a person can belong to several companies.

## Why

A unique parent id stops accidental duplicates. It does not stop a bug from storing company B’s customer id on company A’s property if the code forgets a `where` clause. The composite foreign key makes that insert fail in Postgres.

## Consequences

Prisma relations name both columns. Queries still filter by `organizationId` in the application. The database constraint is the backstop, not a replacement for authorization.
