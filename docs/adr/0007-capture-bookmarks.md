# ADR 0007 — Bookmarks instead of unproven live stills

**Status:** Accepted. While video is recording, the phone writes a bookmark and does not call `takePictureAsync`. The worker can extract a JPEG at that offset. A physical device has not confirmed the recording path.

## Decision

While video is recording, the photo control writes a timestamped bookmark. A simultaneous still is stored only if a physical device test shows `takePictureAsync` succeeds during `recordAsync` without dropping the recording. Otherwise the server extracts a frame at the bookmark time with FFmpeg.

## Why

Expo Camera documents recording to cache and does not document stills during `recordAsync`. Android camera sessions often cannot do both. Claiming a photo the file does not contain would corrupt the estimate’s evidence.

## Consequences

The review UI must say “bookmark” or “frame” or “photo” according to what was stored. User room labels and bookmarks outrank later model guesses about boundaries.
