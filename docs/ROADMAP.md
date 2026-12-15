# Roadmap

**Status:** Phase 0 through Phase 4 are in this repository. Phase 4 sync, private storage, and media jobs are code. A live R2 bucket, a Trigger.dev deploy, and a device playback check were not run. Later phases are not started.

## Phase 0 — Architecture

Recorded in `docs/` and `docs/adr/`.

## Phase 1 — Foundation

Monorepo, Expo with Uniwind, Next.js, design tokens, Prisma tenancy tables, Clerk, one protected tRPC procedure, permission tests, CI, and project rules.

Done when the checks in [TESTING.md](TESTING.md) pass.

## Phase 2 — Organization and projects

Built. Onboarding, company profile, workspace switching, customers, properties, hierarchical areas, projects, assignments, and the first real mobile and web project screens.

Acceptance: a user creates an organization, customer, property, and project. Another organization cannot read them. Roles change what each employee can do. The same project appears on mobile and web.

## Phase 3 — Walkthrough capture

Built on the phone. A development build records video, bookmarks, photos, voice notes, notes, measurements, and room changes into SQLite and the document directory. Expo Go shows that the camera is unavailable. A simulator recording is not proof. Upload of those rows is Phase 4.

## Phase 4 — Sync and media

In the repo. The phone orders outbox rows, retries with backoff, and uploads bytes directly to private R2 when storage credentials exist. The server stores walkthroughs, media, user notes, and measurements. The project page signs playback URLs. Trigger.dev task code probes, thumbnails, extracts audio, and writes bookmark frames, and skips a stage that already succeeded.

Not run: a live R2 bucket, a Trigger.dev deploy, and playback on a physical phone. Empty `S3_*` or `TRIGGER_SECRET_KEY` stays an unconfigured state. The app does not pretend those uploads or jobs succeeded. Company logo upload stays a stub. AI transcription is Phase 5.

## Phase 5 — AI scope

Transcription, observations, scope, evidence links, follow-up questions, gap suggestions, review UI. Suggestions require approval. Stages retry without repeating finished work.

## Phase 6 — Price book and estimates

Company price book, CSV, matching, deterministic engine, mobile review, web editor, versions. Historical estimates do not change when the price book changes.

## Phase 7 — Proposals

Branding, public token links, PDF, immutable versions, approval bound to the snapshot the customer saw. No internal cost or margin on the proposal.

## Phase 8 — Jobber

OAuth, import, quote export, mappings, history, retries. Credentials stay on the server. Duplicate exports do not create duplicate quotes.

## Phase 9 — Pilot readiness

Tenant tests, financial tests, AI evaluations, physical devices, accessibility, monitoring, backups, retention, and deployment docs. The product is not called production-ready before those checks.

## Explicit non-goals

Listed in [PRODUCT.md](PRODUCT.md). Extension points are allowed. Speculative features are not.
