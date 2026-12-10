# Media pipeline

**Status:** Local capture is on the phone. No bucket, upload route, or worker is live. Phase 4 owns upload and processing. The completion route in the web app returns a not-implemented response.

## Privacy

Walkthrough media can show homes, people, documents, and security details. Buckets are private. Downloads use short-lived signed URLs. Original recordings are not attached to public proposals by default. Logs must not contain media bytes, transcripts, or addresses.

Consent copy is shown before the first recording, when capture exists. Retention and deletion are company settings, planned with the media tables.

## Upload

1. An authenticated call creates a `MediaUpload` row scoped to the organization, with content type and size limits.
2. The server returns a short-lived multipart target on private S3-compatible storage (Cloudflare R2 planned).
3. The phone uploads parts directly. Next.js does not proxy the bytes.
4. A completion HTTP route checks ownership, finalizes the object, stores the checksum, and enqueues processing.

Allowed types and maximum sizes are enforced on the server. A client-supplied organization id is never trusted over the session.

## Processing

Trigger.dev, with the official FFmpeg extension. Checkpoints:

1. Probe and metadata
2. Thumbnail
3. Audio extract
4. Representative frames, including frames at user bookmarks
5. Later AI stages

A failed later stage does not repeat a checkpoint that already succeeded.

## Stills during video

`expo-camera` does not document a still capture while `recordAsync` is running, and Android often cannot do both. The capture UI writes a timestamped bookmark. A still captured without stopping the recorder is used only after a physical device proves it. Until then the server extracts a frame at the bookmark. The UI names the method that actually ran. See [adr/0007-capture-bookmarks.md](adr/0007-capture-bookmarks.md).

Video files are not stored in Postgres.
