# Integrations

**Status:** Planned. Not implemented. No Jobber calls are made. Missing credentials must never look like a successful push.

## Shape

`packages/integrations` will define capabilities instead of one giant provider interface:

- connect, disconnect, refresh, validate
- list customers
- list properties where the provider has them
- list quotes
- list products and services where supported
- push a supported resource
- reconcile mappings
- accept webhooks

Jobber is the first adapter. QuickBooks, Xactimate, and Buildertrend are future adapters and have no code. Tests use a mock adapter.

## Jobber, from current public docs

Verified as documented behavior, not as a finished client:

- OAuth 2.0 authorization code with PKCE. The token exchange is server-side. Access tokens last about 60 minutes. Refresh tokens rotate and must be stored encrypted, server-only.
- GraphQL `POST https://api.getjobber.com/api/graphql` with `Authorization` and `X-JOBBER-GRAPHQL-VERSION`.
- Mutations return `userErrors`. Callers check them even when HTTP is 200.
- Clients, properties, quotes, and products/services are documented types.
- The changelog documents `QuoteCreateAttributes`, so quote creation is a real input. Line-item fields will be copied from GraphiQL during Phase 8. They are not invented here.
- Webhooks are a small JSON body (`topic`, `accountId`, `itemId`, `occurredAt`) and must be acknowledged within one second. The handler enqueues work and re-fetches the object with the stored token. Deduplicate on topic, account, item, and occurrence time.
- Jobber’s public webhook docs, as reviewed for this architecture, do not describe an HMAC signature. Until that changes, authenticity is the re-fetch with the company’s token, not a made-up signature check. This limitation stays written down.
- Jobber money fields in the public schema are floats. Convert at the boundary with the estimating rounding rules. Do not store those floats as ScopeSnap money.
- Scopes stay minimal: clients, properties, quotes, and products/services, including the write scope required to create a quote. Confirm the exact scope strings in the Developer Center when the app is registered.
- A quote push requires a person to confirm it. `ExternalResourceMapping` makes a repeat export return the existing Jobber id.

The mobile app never sees Jobber tokens.
