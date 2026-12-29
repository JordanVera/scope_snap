# Media pipeline

**Status:** Upload, completion, and the Trigger.dev task are in the repo. No live R2 bucket or Trigger.dev deploy was run. Missing `S3_*` or `TRIGGER_SECRET_KEY` is reported as not configured. The phone does not delete local files after upload.

## Privacy

Walkthrough media can show homes, people, documents, and security details. Buckets are private. Downloads use short-lived signed URLs. Original recordings are not attached to public proposals by default. Logs must not contain media bytes, transcripts, or addresses.

Consent copy is shown before the first recording, when capture exists. Retention and deletion are company settings, planned with the media tables.

## Upload

1. An authenticated member with `walkthrough:capture` creates a `MediaUpload` row in the session organization, with content type and size limits.
2. The server returns short-lived part URLs. Upload URLs expire in 15 minutes. Playback URLs expire in 10 minutes.
3. The phone PUTs each part directly. Next.js does not proxy the bytes.
4. `POST /api/media/uploads/[id]/complete` checks the Clerk session and ownership, finalizes the multipart upload, stores the size and multipart ETag, and enqueues processing when `TRIGGER_SECRET_KEY` is set.

The phone does not hash a whole video in memory. The probe stage streams the object and stores SHA-256. A repeated complete returns the existing asset.

Server limits: video `video/mp4` up to 1 GiB, voice `audio/mp4` up to 100 MiB, photo `image/jpeg` up to 30 MiB. Part size is 8 MiB. A client-supplied organization id is never trusted over the session. Object keys stay on the server. The Evidence tab asks the photo library for a compatible JPEG or MP4 copy, so camera-roll HEIC and MOV files can be added.

## Processing

`apps/worker` uses Trigger.dev and the official FFmpeg build extension. Checkpoints are `ProcessingJob` rows, unique per asset and stage:

1. Probe, including SHA-256
2. Thumbnail for video and photo
3. Audio extract for video. A voice original is the audio asset. No waveform image is invented.
4. Bookmark JPEGs plus evenly sampled interval frames, capped so the later model call stays within 24 images

A failed later stage does not repeat a checkpoint that already succeeded. Frame samples stay inside the video, away from the last instant, and a failed seek retries a nearby earlier time. A media checkpoint stays pending while Trigger retries it, so Finding rooms keeps waiting until frames and photos are ready or those retries are exhausted. `ffmpeg` is resolved from `FFMPEG_PATH` when the Trigger extension sets it. Unit tests cover the skip decision and frame sampling and do not run FFmpeg.

## Permanent evidence removal

The iPhone Evidence screen can remove photos and videos from a draft. Submitted evidence removal also requires `estimate:edit` on the server. It removes ScopeSnap's copies, not the source in Apple Photos. The server hides deleted originals and derivatives from galleries and AI input immediately. Durable cleanup retries removal of storage objects and aborts unfinished multipart uploads; a final sweep clears objects from previously issued upload requests. The phone retains synced local bytes until server acknowledgment.

## Stills during video

`expo-camera` does not document a still capture while `recordAsync` is running, and Android often cannot do both. The capture UI writes a timestamped bookmark. A still captured without stopping the recorder is used only after a physical device proves it. Until then the server extracts a frame at the bookmark. The UI names the method that actually ran. See [adr/0007-capture-bookmarks.md](adr/0007-capture-bookmarks.md).

Video files are not stored in Postgres.
