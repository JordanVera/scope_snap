# Testing

**Status:** Vitest covers permission policy, procedure access, Postgres tenant isolation, sync idempotency, outbox ordering, and processing checkpoints. Playwright, Maestro, and AI evaluations are planned. Physical device tests are mandatory later and are not replaced by a simulator. FFmpeg is not run in unit tests.

## Now

```bash
pnpm test
pnpm lint
pnpm typecheck
pnpm boundaries
```

Policy tests deny `estimate:view_financials` to a field technician and allow it to an owner. Procedure tests call the router with an empty session and expect `UNAUTHORIZED`. They also call it with a membership fixture and expect the stored role, without Clerk and without a database.

Company procedures reject a missing membership with `PRECONDITION_FAILED` and reject project creation from a viewer or field technician with `FORBIDDEN`. An estimator reaches the tenant lookup. Postgres tests create two companies and assert the second cannot read the first company’s project, that a property cannot reference another company’s customer, and that an area cycle is rejected.

`pnpm boundaries` fails if `apps/mobile` value-imports `@scopesnap/api` or imports `@scopesnap/db` or `@scopesnap/storage`.

Outbox tests order area and walkthrough ahead of a segment whose walkthrough is not ready, reject a mismatched organization, and cap retries. Storage tests reject an oversize upload and expire a fake part URL. Worker tests skip a stage that already succeeded and do not spawn FFmpeg. Postgres tests replay one idempotency key, forbid a viewer, and keep a second company from reading or completing the first company’s upload.

Capture decisions reject a cache path, accept a document-directory path only after the row commits, turn a recording-time photo intent into a bookmark, reject a measurement of `1e2`, and keep committed segments when an unfinished recording is dropped. Address formatting tests turn reverse-geocode parts into a job address and still allow capture when geocode returns nothing. Those tests do not open a camera or read a device location.

Postgres tests write a capture draft with an address, keep `"Address to be added"` when none arrived, accept a later `property.address` correction, let a field technician start a capture draft, refuse a viewer, and keep another company from writing the address.

## Physical device check

Not run. A simulator recording does not count. On a development build from `expo run:ios` or `expo run:android`, after the project is already on the phone and the network is off:

- Start a walkthrough.
- Record, bookmark while recording, and stop.
- Take a photo while stopped.
- Add a note and a measurement.
- Confirm evidence stays listed without naming rooms.
- Background the app.
- Force-quit.
- Reopen the review and confirm every committed segment is still listed.

Do not claim this passed until it is done on a device. Upload, local playback, and the web gallery on a signed-in project were not confirmed on a device. The web gallery was checked in a browser only as far as the signed-out gate.

### iPhone Evidence

Use an iPhone development build that includes `expo-image-manipulator` (rebuild older installs).

- Open **Capture**, confirm Record walkthrough and Upload video or photos are available with no project form, and confirm Estimates lists saved jobs by address.
- Import a HEIC photo, a screenshot, and a video in one selection. Record a clip and confirm stopping returns to the same grid. Check thumbnails, video durations, previews, and the bottom Submit button.
- Remove a mixed batch and confirm the originals remain in Apple Photos. Reopen the draft offline and verify that the remaining items are still there.
- Submit and reconnect. Check the six-step loader and confirm the draft estimate only appears after processing. From submitted Evidence, remove an item and resubmit; verify it is absent on a second device and that a saved estimate version is unchanged.

## Phase 1 manual checks

- `pnpm dev:web` serves the marketing shell.
- `pnpm dev:mobile` serves the tab shell, and Uniwind classes change the screen (true-black background, orange button).
- `pnpm db:migrate` applies the tenancy migration.
- With Clerk keys, web sign-in completes and the phone can obtain a session token.
- Without a session, `session.current` is rejected.
- With keys absent, sign-in is reported as not configured. That check is then unmet, not mocked.

## Later

- Unit: money, markup versus margin, tax, optional items, AI schema rejection, estimate transitions. Sync ordering is covered now.
- Integration: tRPC against Postgres, cross-tenant reads, upload authorization, proposal immutability, Jobber idempotency. External providers mocked.
- Playwright: onboarding, project create, price book, estimate edit, publish, customer approval, forbidden access.
- Maestro: sign-in, project, walkthrough, offline restart, sync, estimate review.
- Devices: camera, microphone, large video, offline, interruptions, low storage, playback. Simulator camera is not enough.
- AI fixtures: completeness, duplicates, unsupported quantities, match accuracy, evidence links, questions, contractor intent.

Do not claim a test passed unless it was executed.
