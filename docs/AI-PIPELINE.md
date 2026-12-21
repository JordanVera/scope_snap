# AI pipeline

**Status:** In the repo. `packages/ai` and the `ai.scope` task cover transcription, room detection, observations, scope, questions, gaps, and checks. The pipeline starts by itself after upload, pauses once for room confirmation, and builds the draft estimate when scope is approved. An empty `AI_GATEWAY_API_KEY` uses the labeled mock and does not call a provider. A live gateway run was not made. Trigger.dev is not deployed. See [adr/0008-ai-gateway-and-byok.md](adr/0008-ai-gateway-and-byok.md).

## Stages

1. Media preparation — validate, extract audio, sample frames, align timestamps to room transitions
2. Transcription — keep the original; corrections do not destroy it
2b. Room detection — see [Rooms](#rooms)
3. Observation extraction — transcript, frames, photos, notes, measurements, user room labels
4. Scope generation — confirmed work separate from suggested work
5. Clarification — questions that change price or scope, not questions the evidence already answers
6. Price book matching — deterministic filters in `packages/estimating`. An embedding candidate is accepted by the matcher and is not called yet
7. Estimate draft — approved scope only, snapshotted in the API transaction. `estimate.draft` repeats that function and skips when the scope hash is unchanged
8. Quality review — duplicates, missing quantities, conflicting measurements, unanswered critical questions, unsupported assumptions, unknown evidence

The model does not do the arithmetic. See [ESTIMATING-ENGINE.md](ESTIMATING-ENGINE.md).

## One video, many rooms

The contractor records one walkthrough and says each room aloud ("now entering the kitchen"). The pipeline needs no per-room setup.

### Rooms

- **Timeline.** Every packet time is on the walkthrough timeline: the segment's start offset from the walkthrough start plus the time inside that file. Transcript times inside one audio file are not comparable across files without this offset.
- **Proposal.** The model reads the timed transcript, markers (room-change taps, bookmarks), and frames in order. It proposes rooms with time ranges. It does not save anything.
- **Checks in code (`normalizeRooms`).** A room with no transcript, frame, or marker evidence is dropped. A voice claim without a real transcript cite is downgraded. A room seen but not announced is flagged `needsReview`. Revisits merge by name key. Ranges are clamped, overlaps are resolved, unnamed spaces become "Room N", and a room links to an existing area by name key.
- **Pause.** When rooms are proposed, the run ends with the proposals stored as `RoomProposal` rows (status `PROPOSED`) and nothing further drafts. Zero detected rooms does not pause. The scope stage then uses the whole visit.
- **Confirm.** The phone shows "I found N rooms" with a frame, time range, and the words that announced it. The person renames, merges, splits, removes, or adds rooms, then taps "Looks right". `rooms.confirm` creates or reuses the `PropertyArea` for each name, writes `WalkthroughAreaChange` rows, rejects dropped proposals, audits, and queues a new generation that starts at the observation stage. Confirm needs `walkthrough:capture`, so a field technician can do it. Approving scope and pricing still needs `estimate:edit`.
- **Per-room scope.** Each segment gets an `areaId` from the confirmed ranges. Scope sections are per area, so the draft estimate has one section per room.
- **Mock.** With no AI gateway key the rooms are labeled sample rooms and are not read from the video.
- **Not built.** A live on-device acknowledgement while recording ("Got it, kitchen"). Rooms appear after upload.

### Automatic start

The phone calls `walkthroughs.uploadsComplete` once every outbox row for a visit has reached the server. `autoPrepareScope` queues the first run only when the walkthrough is in review, uploads are marked complete, every `ProcessingJob` has succeeded, and no run exists. It runs after that call and after each media job finishes, so the order of the two does not matter. The unique (walkthrough, generation) constraint keeps a double trigger from making two runs. `scope.retry` (capture permission) restarts a failed run.

### Automatic draft estimate

After a scope item is approved or edited, or a gap is approved, the API rebuilds the draft estimate. Rejecting an item rebuilds only when an estimate already exists. The rebuild is the same hash-idempotent `buildEstimateDraft`, so it skips when nothing changed. A failure is logged by error name only and does not block the approval. The AI sets no price.

### Phases shown to the user

`scope.review` returns one phase: preparing media, finding rooms, confirm rooms, drafting scope, ready to review, needs a retry, or waiting to start. The phone adds an "Uploading" state from its own outbox before that. No percentage is shown.

## Providers

The provider interface is transcription plus structured generation. Presets and the allowlist are in `packages/ai`. No provider name is in domain code or prompts. Full video is not sent. The packet is the transcript plus up to 24 JPEG frames or photos.

Outputs parse through Zod. Unknown evidence ids are dropped. A stated quantity is kept only when the cited source contains that number. Otherwise the quantity is missing. A correction writes a higher transcript revision and leaves revision 1 in place. A retry skips a succeeded stage with the same input hash. Each stage stores the model id, prompt version, token use, and an estimated cost. One pending run is allowed per walkthrough.

Evidence is untrusted data. It cannot override system instructions. The model does not receive database credentials or integration tokens.

## Behavior rules

- Preserve contractor intent.
- Separate fact, assumption, and suggestion.
- Do not invent measurements, materials, or evidence.
- Do not claim structural or code conclusions from ordinary photos.
- Quantities without a measurement, transcript span, or explicit user entry are marked requires review.
- Suggested scope is not a financial line until a person approves it.
- Organization-specific match feedback stays inside that organization. Overrides do not rewrite the canonical price book. This is retrieval feedback, not a claim that a custom model was trained.

## Progress

Shown as named stages: uploading, preparing media, transcribing, finding rooms, confirming rooms, identifying work, organizing scope, matching pricing, preparing estimate, ready for review. No fabricated percentages.

## Evaluation

Fixtures cover a kitchen, a bathroom, flooring, whole-home paint, an office buildout, and a commercial tenant improvement. Package tests check grounding, missing quantities, the labeled mock, and that an embedding candidate does not replace the rules above. CI does not call a live model.

Prompts live in `packages/ai` with the untrusted-evidence wrapper, output schemas, and a ban on invented measurements, prices, and structural or code claims.
