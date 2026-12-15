---
name: Phase 4 sync media
overview: Add server walkthrough and media tables, a private R2 storage package, a durable phone outbox that uploads bytes directly, and Trigger.dev jobs that produce thumbnails, audio, and bookmark frames for gallery playback.
todos:
  - id: schema
    content: Add Phase 4 Prisma models, composite tenant keys, and a forward migration
    status: completed
  - id: storage
    content: Create packages/storage for private R2 multipart and signed downloads, and ban it from mobile
    status: completed
  - id: sync-api
    content: Add idempotent sync and media-upload tRPC procedures plus the completion route
    status: completed
  - id: outbox
    content: "Promote the phone outbox: ordering, retries, org lock, foreground and manual sync, direct part upload"
    status: completed
  - id: worker
    content: Add the Trigger.dev worker with checkpointed probe, thumbnail, audio, and bookmark frames
    status: completed
  - id: gallery
    content: Play local media on the phone and signed walkthrough media on the web project page
    status: completed
  - id: tests-docs
    content: Cover tenant isolation, idempotency, ordering, and checkpoints; update phase docs to match what ran
    status: completed
isProject: false
---

# Phase 4 — Sync and media

Capture already writes walkthroughs, segments, entries, and `local_only` outbox rows in [apps/mobile/src/capture/repository.ts](apps/mobile/src/capture/repository.ts). Nothing uploads. This phase makes the phone sync those rows, stores media in private Cloudflare R2, and plays the results on the phone and the project page.

AI transcription, scope, price book, proposals, Jobber, and company logo upload stay later phases. The settings copy that says logo upload is Phase 4 stays a stub. User notes sync as contractor observations. Model-written observations do not run.

```mermaid
sequenceDiagram
  participant Phone
  participant Api as tRPC
  participant R2 as PrivateR2
  participant Complete as CompleteRoute
  participant Worker as TriggerDev
  Phone->>Api: metadata ops in dependency order
  Api-->>Phone: existing row for same idempotency key
  Phone->>Api: create MediaUpload
  Api-->>Phone: short-lived part URLs
  Phone->>R2: PUT parts directly
  Phone->>Complete: finalize with part ETags
  Complete->>R2: complete multipart
  Complete->>Worker: enqueue media job
  Worker->>R2: thumbnail, audio, bookmark frames
```

## Data model

New forward-only Prisma migration in [packages/db/prisma/schema.prisma](packages/db/prisma/schema.prisma). Every company row has `organizationId`, a leading index, and `@@unique([id, organizationId])`. Children use composite foreign keys, same pattern as `Property` → `Customer`. Ids are the phone’s UUIDv7 values. No `@default(uuid())`.

- `Walkthrough` — project, status `recording` or `review`, `startedAt`, optional `endedAt`, `interrupted`. Append-only after create except status, end time, and the interrupted flag.
- `WalkthroughSegment` — walkthrough, kind `video` or `voice`, duration, `startedAt`. No bytes.
- `MediaAsset` — original or derived (`video`, `voice`, `photo`, `thumbnail`, `audio`, `frame`). Object key, content type, byte size, optional SHA-256, optional parent asset, optional segment or entry. Private key only. Never a public URL.
- `MediaUpload` — asset intent, multipart upload id, size limit, content type, status `open`, `completed`, or `abandoned`.
- `Observation` — user note only. `source` is `user`. Version starts at 1. No model payload.
- `Measurement` — decimal quantity (precision 14 scale 4) and unit `ft`, `in`, `sq ft`, `m`, or `count`. Version starts at 1.
- `EvidenceReference` — bookmark, photo, or extracted frame. Optional segment, `offsetMs`, and media asset. This is not a scope-item link.
- `ProcessingJob` — one row per asset and stage: `probe`, `thumbnail`, `audio`, `frames`. Status `pending`, `succeeded`, or `failed`. Unique `(mediaAssetId, stage)` so a retry skips a stage that already succeeded.
- `SyncReceipt` — unique `(organizationId, idempotencyKey)` so a duplicate delivery returns the existing entity.

`area.local` creates a `PropertyArea` on the project’s property, using the phone’s area id. Retention stays “keep until the user clears storage.” No purge job.

## Storage package

Create [packages/storage](packages/storage) now that it has real code. It talks to R2 with the S3 API (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`). Uncomment those keys in [.env.example](.env.example) and add `TRIGGER_SECRET_KEY`. Empty values stay empty.

The package exposes create multipart upload, presign part URLs, complete multipart, and presign a short-lived download. It does not import Prisma. Missing credentials throw a configuration error. Tests use an in-memory fake that is named as a fake. The app never pretends an upload succeeded when R2 is not configured.

Limits, enforced on the server: video `video/mp4` up to 1 GiB, voice `audio/mp4` up to 100 MiB, photo `image/jpeg` up to 30 MiB. Part size 8 MiB. Upload URLs expire in 15 minutes. Playback URLs expire in 10 minutes.

Block `@scopesnap/storage` from [apps/mobile](apps/mobile) in [eslint.config.mjs](eslint.config.mjs) and [scripts/check-mobile-boundaries.mjs](scripts/check-mobile-boundaries.mjs). The phone receives presigned URLs only.

## Sync protocol

Pure ordering, backoff, and org matching live next to the capture decisions so Vitest can run them without a device. Order is area, walkthrough, segment metadata, entry metadata, then bytes. An operation waits until every dependency id is `synchronized`. The active organization must equal the outbox `organization_id`. A mismatch is skipped, not retargeted.

Backoff is exponential with jitter, stored in `next_attempt_at`. After 8 attempts the row becomes `requires_attention`. `UNAUTHORIZED` pauses the queue and leaves files in place. The engine runs when the app is foregrounded and `expo-network` reports a connection, and when the user taps Sync on the home tab. It does not claim uploads finish after the OS kills the app.

New tRPC router `sync` in [packages/api](packages/api), `walkthrough:capture` required. Apply is idempotent inside the caller’s organization. A second company gets not found. Viewers are forbidden.

Metadata operations read the SQLite row, not only the thin JSON already stored:

- `area.local`, `walkthrough.start`, `walkthrough.review`
- `segment.video` and `segment.voice` without bytes
- `entry.note`, `entry.measurement`, `entry.room`, `entry.bookmark`, `entry.photo` metadata

On-device schema moves to version 2 in [apps/mobile/src/capture/database.ts](apps/mobile/src/capture/database.ts): `version` on notes and measurements, plus upload bookkeeping columns (`byte_size`, `content_type`) filled at sync time. Existing version 1 databases migrate forward. Local files are not deleted after upload.

## Direct upload and completion

After segment or photo metadata is synchronized, the phone calls `media.uploads.create`. The server inserts `MediaUpload` and returns part URLs. The phone PUTs each byte range with `expo-file-system` directly to R2. Next.js never proxies the body.

Replace the stub in [apps/web/src/app/api/media/uploads/[id]/complete/route.ts](apps/web/src/app/api/media/uploads/[id]/complete/route.ts). It uses the same Clerk session context as tRPC, checks `walkthrough:capture`, confirms the upload belongs to the session organization, completes the multipart upload, stores size and the multipart ETag, and enqueues the media task. A repeated complete returns the existing asset. The probe stage later streams the object and stores SHA-256. The phone does not load a whole video into memory to hash it.

The outbox row for the bytes stays `synchronizing` until this route succeeds, then `processing`, then `synchronized` once required stages succeed. A later stage failure does not mark an earlier succeeded `ProcessingJob` as pending.

## Trigger.dev media jobs

Add [apps/worker](apps/worker) as its own deploy, with `@trigger.dev/sdk` and the official FFmpeg build extension. Secrets stay in that app’s environment. Tasks are checkpointed against `ProcessingJob`:

- Video: probe, thumbnail, audio extract, one JPEG frame per bookmark offset.
- Voice: probe, and mark the original as the audio asset. No fake waveform thumbnail.
- Photo: probe and a resized thumbnail.

Derived objects are new `MediaAsset` rows plus an `EvidenceReference` for each frame. The review label stays “bookmark” until that frame exists, then “frame.” Unit tests cover the skip-if-succeeded decision and do not run FFmpeg. A live Trigger deploy is not claimed when `TRIGGER_SECRET_KEY` is empty. The completion route then reports that processing is not configured.

## Gallery playback

Mobile review in [apps/mobile/src/capture/review-screen.tsx](apps/mobile/src/capture/review-screen.tsx) plays local files now: `expo-video` for video, `expo-audio` for voice, and an image for photos. Bookmarks stay labeled bookmarks. Upload state is the real outbox status. The “Upload is not built” and home-tab “Offline sync is not built yet” lines go away.

The web project page in [apps/web/src/app/app/projects/[projectId]/page.tsx](apps/web/src/app/app/projects/[projectId]/page.tsx) lists walkthroughs for any mirrored member of that company. Playback uses short-lived signed URLs. Thumbnails, extracted audio, and frames appear when those jobs have succeeded. Empty, offline, and unconfigured storage states say what is true. No cost or margin. No media bytes, addresses, or tokens in logs.

## Tests and docs

- Ordering, backoff, org lock, and checkpoint skip: Vitest, no camera and no network.
- Postgres: a second organization cannot read the first company’s walkthrough or complete its upload. A duplicate idempotency key returns the original row. A viewer cannot push.
- Storage fake covers part URL expiry and size rejection. The fake is labeled.
- Update status lines in [docs/ROADMAP.md](docs/ROADMAP.md), [docs/MEDIA-PIPELINE.md](docs/MEDIA-PIPELINE.md), [docs/OFFLINE-SYNC.md](docs/OFFLINE-SYNC.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATABASE.md](docs/DATABASE.md), and [docs/adr/0006-trigger-dev-for-media.md](docs/adr/0006-trigger-dev-for-media.md) to match the code. Do not call device recording, a live R2 bucket, or a Trigger deploy done unless those actually ran.

Web gallery behavior gets a browser pass against the local app. Phone capture and playback still need a development build on a device, and that check stays unmet.
