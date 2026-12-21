# ADR 0006 — Trigger.dev for media and AI jobs

**Status:** Accepted. Media task code is in `apps/worker`. Not deployed. A live run is not claimed while `TRIGGER_SECRET_KEY` is empty.

## Decision

Long work runs on Trigger.dev: probe, thumbnail, audio extract, frames, transcription, scope stages, PDF, and integration sync. The official FFmpeg build extension is the video toolchain. Vercel functions are the request path, not the video path.

## Why

Those stages outlive a serverless request and need a system package. Checkpointed tasks let a failed estimate stage skip audio extraction that already finished. Inngest-on-Vercel would still be bound to the function timeout for each step.

## Consequences

Workers are a second deploy with their own environment. Secrets for the model and the bucket stay there, not in the Expo bundle. The web completion route finalizes the upload and enqueues `media.process` only when `TRIGGER_SECRET_KEY` is set. Otherwise it reports that processing is not configured. `ai.scope` and `estimate.draft` are in this worker. PDF and integration tasks are not. None of these tasks are deployed, and an empty `TRIGGER_SECRET_KEY` does not run them. Estimate totals are also computed in the API transaction so a draft does not wait on Trigger.
