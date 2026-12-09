# Security

**Status:** Phase 1 enforces authentication on the protected procedure, stores roles, and keeps secrets out of the client bundle. Tenant isolation tests for business records arrive with those records. This is not a certification and not a completed security review.

## Rules in force

- Server-side session checks. The phone sends a Clerk bearer token. Cookies are not the only path.
- Permission decisions run in `packages/auth` on the server.
- Zod on inputs that cross the API.
- `.env` is gitignored. `.env.example` has empty placeholders.
- `CLERK_SECRET_KEY` and future provider secrets are read only on the server.
- Publishable Clerk keys may use `NEXT_PUBLIC_` and `EXPO_PUBLIC_`. Nothing else from the secret list may.
- Customer proposal routes, when built, use unguessable tokens stored as hashes, noindex, and no-store cache. Recipients do not become organization members.
- Webhook routes verify the provider’s documented mechanism. Clerk webhooks verify the Svix signature. Jobber’s gap is documented in [INTEGRATIONS.md](INTEGRATIONS.md).

## Not claimed

SOC 2, HIPAA, e-sign compliance, or a finished penetration test. Proposal approval will be an acknowledgment bound to a version, and it will not be marketed as a qualified electronic signature until that review happens.

## Data that must not leak

Customer contact details, property addresses, internal prices, margins, employee permission maps, private photos, recordings, integration tokens, and model API keys. Analytics events, when added, exclude transcripts, addresses, proposal bodies, and prices.

## Local devices

Tokens use SecureStore. Unsynced media sits in the app sandbox. Logout does not delete the outbox. A workspace switch cannot upload that outbox into a different company.

## Logging

Structured logs. Redact emails, addresses, tokens, and authorization headers. Do not log request bodies for media or proposals.
