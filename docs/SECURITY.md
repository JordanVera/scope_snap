# Security

**Status:** Company procedures check authentication, membership, and role. Postgres tests cover cross-tenant projects, scope, price books, and estimates. Secrets stay out of the client bundle. This is not a certification and not a completed security review.

## Rules in force

- Server-side session checks. The phone sends a Clerk bearer token. Cookies are not the only path.
- Permission decisions run in `packages/auth` on the server.
- Zod on inputs that cross the API.
- `.env` is gitignored. `.env.example` has empty placeholders.
- `CLERK_SECRET_KEY`, `AI_GATEWAY_API_KEY`, `AI_SECRETS_KEY`, and provider secrets are read only on the server and the worker.
- Publishable Clerk keys may use `NEXT_PUBLIC_` and `EXPO_PUBLIC_`. Nothing else from the secret list may.
- Customer proposal routes, when built, use unguessable tokens stored as hashes, noindex, and no-store cache. Recipients do not become organization members.
- Webhook routes verify the provider’s documented mechanism. Clerk webhooks verify the Svix signature. Jobber’s gap is documented in [INTEGRATIONS.md](INTEGRATIONS.md).

## Not claimed

SOC 2, HIPAA, e-sign compliance, or a finished penetration test. Proposal approval will be an acknowledgment bound to a version, and it will not be marketed as a qualified electronic signature until that review happens.

## Data that must not leak

Customer contact details, property addresses, internal prices, margins, employee permission maps, private photos, recordings, integration tokens, and model API keys. Estimate and price-book payloads omit unit cost, markup, margin, and extended cost unless the caller has `estimate:view_financials`. Company provider keys are stored as ciphertext. The settings screen returns the last four characters. Analytics events, when added, exclude transcripts, addresses, proposal bodies, and prices. Audit rows for key changes, scope approval, price-book commits, and estimate saves do not include the secret, the transcript, or the price.

## Local devices

Tokens use SecureStore. Unsynced media sits in the app sandbox. Logout does not delete the outbox. A workspace switch cannot upload that outbox into a different company.

## Logging

Structured logs. Redact emails, addresses, tokens, and authorization headers. Do not log transcripts, media bytes, prices, or request bodies for media or proposals.
