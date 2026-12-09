# ADR 0005 — Decimal strings on the API

**Status:** Accepted. Validators exist. No money field is on the wire yet because estimates are not built.

## Decision

Quantities, rates, and money cross tRPC as decimal strings validated by Zod. Instants cross as ISO strings. The API does not use superjson and does not expose Prisma `Decimal`.

## Why

The phone must not import Prisma. A transformer that understands Prisma decimals would pull that type into the client. Strings are exact, language-neutral, and easy to reject when malformed.

## Consequences

Server code converts at the edge of `packages/db` and, later, `packages/estimating`. Clients do not do financial arithmetic to produce a customer total. Display formatting is separate from the stored decimal.
