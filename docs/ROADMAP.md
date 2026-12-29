# Roadmap

**Status:** Phase 0 through Phase 6, and the one-video flow (6.5), are in this repository. A live R2 bucket, a Trigger.dev deploy, a live model call, and a device playback check were not run. Phases 7 through 9 are not started.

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

In the repo. Transcription, room detection, room dimensions, observations, scope, evidence links, follow-up questions, gap suggestions, regional rates, and the review screens. Generated scope becomes draft estimate lines. Saving a version confirms the draft. A succeeded stage is skipped on retry. Empty gateway credentials use the labeled mock, which has no prices. A live model call was not run.

## Phase 6 — Price book and estimates

In the repo. Company price book, CSV preview and commit, match order, the decimal engine, web editor, and mobile priced review. A saved version keeps its amounts after the book changes. The local development database accepted migrations `20261215120000_phase5_ai_scope` and `20261215130000_phase6_price_book`. That is not a hosted deploy. The phone was not checked on a device. Embeddings are not called.

## Phase 6.5 — One-video flow

In the repo, as code and unit tests only. Mobile Capture starts a walkthrough or an upload with no project step. The phone fills the job address from the current location when it can, and a draft job is made offline (`project.draft` sync op). After evidence is submitted, the pipeline starts by itself, detects rooms from photos and video frames, accepts those rooms, and drafts an itemized estimate per room. Room editing is not part of this flow. Generated lines are included in the draft total. The contractor edits, removes, or reprices lines. Details are in [AI-PIPELINE.md](AI-PIPELINE.md).

The local development database accepted migration `20261228220000_auto_estimate_rates`. Not run: a live model call, a Trigger.dev deploy, and a device check. A live on-device "Got it, kitchen" acknowledgement during recording is not built. Rooms appear after upload.

## Phase 7 — Proposals

Branding, public token links, PDF, immutable versions, approval bound to the snapshot the customer saw. No internal cost or margin on the proposal.

## Phase 8 — Jobber

OAuth, import, quote export, mappings, history, retries. Credentials stay on the server. Duplicate exports do not create duplicate quotes.

## Phase 9 — Pilot readiness

Tenant tests, financial tests, AI evaluations, physical devices, accessibility, monitoring, backups, retention, and deployment docs. The product is not called production-ready before those checks.

## Explicit non-goals

Listed in [PRODUCT.md](PRODUCT.md). Extension points are allowed. Speculative features are not.
