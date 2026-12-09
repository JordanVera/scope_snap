# ADR 0006 — Trigger.dev for media and AI jobs

**Status:** Accepted as the planned worker. Not deployed. No task code is in the repo.

## Decision

Long work runs on Trigger.dev: probe, thumbnail, audio extract, frames, transcription, scope stages, PDF, and integration sync. The official FFmpeg build extension is the video toolchain. Vercel functions are the request path, not the video path.

## Why

Those stages outlive a serverless request and need a system package. Checkpointed tasks let a failed estimate stage skip audio extraction that already finished. Inngest-on-Vercel would still be bound to the function timeout for each step.

## Consequences

Workers are a second deploy with their own environment. Secrets for the model and the bucket exist there, not in the Expo bundle. Until Phase 4, the web completion route is a stub.
