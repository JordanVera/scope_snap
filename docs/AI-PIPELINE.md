# AI pipeline

**Status:** In the repo. `packages/ai` and the `ai.scope` task cover transcription, room detection, observations, scope, questions, gaps, and checks. The pipeline starts by itself after upload, accepts detected rooms in code, and builds the draft estimate when scope is approved. An empty `AI_GATEWAY_API_KEY` uses the labeled mock and does not call a provider. A live gateway run was not made. Trigger.dev is not deployed. See [adr/0008-ai-gateway-and-byok.md](adr/0008-ai-gateway-and-byok.md).

## Stages

1. Media preparation — validate, extract audio, write the 16 kHz WAV used for transcription, sample frames, align timestamps to room transitions
2. Transcription — keep the original; corrections do not destroy it. Audio files are transcribed in parallel
2b. Room detection — see [Rooms](#rooms)
3. Observation extraction — transcript, frames, photos, notes, measurements, user room labels
4. Scope generation — confirmed work separate from suggested work
5. Clarification — questions that change price or scope, not questions the evidence already answers
6. Price book matching — deterministic filters in `packages/estimating`. An embedding candidate is accepted by the matcher and is not called yet
7. Estimate draft — approved scope only, snapshotted in the API transaction. `estimate.draft` repeats that function and skips when the scope hash is unchanged
8. Quality review — duplicates, missing quantities, conflicting measurements, unanswered critical questions, unsupported assumptions, unknown evidence

Observation, scope, questions, and gaps read the same evidence packet and run together after rooms are accepted. Checks run after those four succeed.

The model does not do the arithmetic. See [ESTIMATING-ENGINE.md](ESTIMATING-ENGINE.md).

## One video, many rooms

The contractor records one walkthrough and says each room aloud ("now entering the kitchen"). The pipeline needs no per-room setup.

### Rooms

- **Timeline.** Every packet time is on the walkthrough timeline: the segment's start offset from the walkthrough start plus the time inside that file. Transcript times inside one audio file are not comparable across files without this offset.
- **Proposal.** The model reads the timed transcript, markers (room-change taps, bookmarks), and frames in order. It proposes rooms with time ranges. It does not save anything.
- **Checks in code (`normalizeRooms`).** A room with no transcript, frame, or marker evidence is dropped. A voice claim without a real transcript cite is downgraded. A room seen but not announced is flagged `needsReview`. Revisits merge by name key. Ranges are clamped, overlaps are resolved, unnamed spaces become "Room N", and a room links to an existing area by name key.
- **Accept.** After those checks, code creates or reuses the `PropertyArea` for each name, writes `WalkthroughAreaChange` rows, marks the rooms `CONFIRMED`, and continues the same run into observation. Zero detected rooms does not stop the run. The scope stage then uses the whole visit.
- **Revise.** After review is ready, the phone can show the accepted rooms. A person may rename, merge, split, remove, or add rooms, then save. `rooms.confirm` replaces the accepted markers, rejects dropped rooms, audits, and queues a new generation that starts at the observation stage. A revision is rejected while a run is pending. Confirm needs `walkthrough:capture`, so a field technician can do it. Approving scope and pricing still needs `estimate:edit`. Suggested scope is replaced on redraft. Approved items stay.
- **Per-room scope.** Each segment gets an `areaId` from the accepted ranges. Scope sections are per area, so the draft estimate has one section per room.
- **Mock.** With no AI gateway key the rooms are labeled sample rooms and are not read from the video.
- **Not built.** A live on-device acknowledgement while recording ("Got it, kitchen"). Rooms appear after upload.

### Automatic start

The phone calls `walkthroughs.uploadsComplete` once every outbox row for a visit has reached the server. Sync still does this automatically after a finished visit. On the review page, **Generate scope** is the same handoff when evidence is already in place and the run has not started: it saves any selected files, finishes the visit if needed, syncs, and marks uploads complete. `autoPrepareScope` queues the first run when the walkthrough is in review, uploads are marked complete, every audio source is ready, and no run exists. Video audio extraction and voice probe are enough; photos and bookmark frames may still be processing. The rooms stage waits for frames. Observation waits for photos. It runs after that call and after each media job finishes, so the order of the two does not matter. A leftover `PROPOSED` room list is accepted and observation is queued. The unique (walkthrough, generation) constraint keeps a double trigger from making two runs. If a media or scope task stays queued with no worker, the review poll queues it again after 90 seconds. A failed media checkpoint shows as a failed pipeline. `scope.retry` (capture permission) retries failed media, then restarts a failed run from the earliest failed stage.

### Automatic draft estimate

After a scope item is approved or edited, or a gap is approved, the API rebuilds the draft estimate. Rejecting an item rebuilds only when an estimate already exists. The rebuild is the same hash-idempotent `buildEstimateDraft`, so it skips when nothing changed. A failure is logged by error name only and does not block the approval. The AI sets no price.

### Phases shown to the user

`scope.review` returns one phase: preparing media, finding rooms, drafting scope, ready to review, needs a retry, or waiting to start. The phone adds an "Uploading" state from its own outbox before that. No percentage is shown.

## Providers

The provider interface is transcription plus structured generation. Presets and the allowlist are in `packages/ai`. No provider name is in domain code or prompts. Full video is not sent. The packet is the transcript plus up to 24 JPEG frames or photos, resized so the longest edge is at most 1280. Rooms and observations receive those images. Scope uses the transcript and accepted room labels.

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

Shown as named stages: uploading, preparing media, transcribing, finding rooms, drafting scope, ready for review. No fabricated percentages.

## Evaluation

Fixtures cover a kitchen, a bathroom, flooring, whole-home paint, an office buildout, and a commercial tenant improvement. Package tests check grounding, missing quantities, the labeled mock, and that an embedding candidate does not replace the rules above. CI does not call a live model.

Prompts live in `packages/ai` with the untrusted-evidence wrapper, output schemas, and a ban on invented measurements, prices, and structural or code claims.
