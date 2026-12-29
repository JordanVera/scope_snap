# Offline sync

**Status:** The phone outbox orders, retries, and uploads when the app is foregrounded or the user taps Sync. Postgres tests cover idempotency and tenant isolation. A physical device has not confirmed capture or playback. Local files stay after upload.

The phone is the system of record until the server confirms the upload.

## Local storage

- `expo-sqlite` for structured capture data and the outbox. A small typed SQL module and SQL migrations inside the app. No second ORM. Prisma does not run on the phone.
- Media bytes in the app document directory (`expo-file-system` `Paths.document`).
- Camera and audio temp files may start in cache. A capture is successful only after the file is copied into the document directory and the SQLite row commits. A cache URI alone is a failure.
- Session tokens in `expo-secure-store`. Project media is not a session token. Extra encryption for local project data will be evaluated before pilot, and is not claimed today.

## Works offline

Draft jobs started from Capture, previously synced jobs already on the device, areas, walkthroughs, video segments, photos, voice notes, text notes, measurements, room transitions, and local review. Location can be read offline. Reverse geocoding usually needs a network and never blocks capture.

AI processing and proposal publishing require a network. The UI must say that.

## Outbox

Each operation stores:

- operation id
- organization id taken at capture time
- local entity id
- operation type
- payload
- dependency ids
- idempotency key
- created time
- attempt count
- status
- last error
- next attempt time

Statuses: local only, pending synchronization, synchronizing, uploaded, processing, synchronized, failed, requires attention.

Implemented order: project draft, property address, area, walkthrough, segment metadata, entry metadata, then bytes. An operation waits until each dependency that exists in the outbox has its metadata ready. Capture starts a draft customer, property, and project from ids made on the phone (`project.draft`, needs `walkthrough:capture`). The phone fills the property address from the current location when it can. If the address arrives after the draft has synced, `property.address` updates that property. A missing address keeps `"Address to be added"` so regional pricing can fall back to the company service area. Other customers, properties, and projects are created online on the web and are not outbox rows. After a visit has nothing left to upload, the phone tells the server once (`walkthroughs.uploadsComplete`), which lets the AI pipeline start. Bytes go direct to object storage. A byte row stays synchronizing until the complete-upload call succeeds, then processing until required stages succeed. Metadata-only rows become synchronized when the server accepts them.

After 8 attempts the row is `requires_attention`. Backoff is exponential with jitter. `UNAUTHORIZED` and missing storage configuration pause the queue and do not burn an attempt. A mismatched active organization is skipped and is not retargeted.

## Runtime behavior

Sync runs when the app is foregrounded and `expo-network` reports a connection, and when the user taps Sync. Retries use exponential backoff and jitter.

The active Clerk organization must equal the operation’s organization id. Switching workspaces does not retarget the queue.

An expired session pauses the queue and keeps the files. Background execution is best-effort. The OS can kill it. Resume happens on the next foreground. The product does not promise uploads finish while terminated.

Duplicate deliveries return the existing server row for that idempotency key.

On iPhone, a new project's or estimate's Evidence draft stays on the phone until Submit. The user can remove media that never synced at once. For media the server may know about, removal hides it immediately but keeps the local file until the server acknowledges the deletion. Submitted media removal requires estimator access. A gallery refresh receives explicit deletion records and removes matching local copies; a missing playback URL is not a deletion. Apple Photos originals are unaffected.

Notes and measurements carry a version. Removing submitted media increments the server's evidence revision. Submit queues regeneration against that revision after pending removals sync. A concurrent change on another device requires reviewing the newer evidence before submitting again. Saved estimate versions are not rebuilt.

## Device limits

Phone calls, backgrounding, low battery, low storage, and process death can interrupt recording. The app must keep segments already committed. It must not promise uninterrupted recording when the OS will not allow it.
