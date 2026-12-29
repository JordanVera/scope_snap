# AI pipeline

**Status:** In the repo. `packages/ai` and the `ai.scope` task cover transcription, room detection, observations, scope, questions, gaps, regional rates, and checks. The pipeline starts by itself after upload, detects rooms from photos and video frames, accepts those rooms in code, prices unmatched lines, and builds a draft estimate when scope is ready. An empty `AI_GATEWAY_API_KEY` uses the labeled mock and does not call a provider. A live gateway run was not made. Trigger.dev is not deployed. See [adr/0008-ai-gateway-and-byok.md](adr/0008-ai-gateway-and-byok.md).

## Stages

1. Media preparation — validate, extract audio, write the 16 kHz WAV used for transcription, sample bookmark and interval frames, align timestamps to room transitions
2. Transcription — keep the original; corrections do not destroy it. Audio files are transcribed in parallel
2b. Room detection — see [Rooms](#rooms)
2c. Room dimensions — stated length, width, and height are grounded in code. A missing axis may be estimated from photos and frames. Code derives floor area, ceiling area, floor perimeter, and gross wall area. The model does not multiply.
3. Observation extraction — transcript, frames, photos, notes, measurements, user room labels, accepted room dimensions
4. Scope generation — confirmed work separate from suggested work
5. Clarification — questions that change price or scope, not questions the evidence already answers
6. Price book matching — deterministic filters in `packages/estimating`. An embedding candidate is accepted by the matcher and is not called yet
6b. Regional rates — for lines the book does not match, the model proposes standard and high-end unit rates for the job or service-area address. Code stores the decimal strings. The engine multiplies quantity by the unit rate
7. Estimate draft — suggested, approved, and edited scope, snapshotted in the API transaction. Generated lines are included in the draft total. `estimate.draft` repeats that function and skips when the scope hash is unchanged
8. Quality review — duplicates, missing quantities, conflicting measurements, unanswered critical questions, unsupported assumptions, unknown evidence

The dimensions stage runs after rooms are accepted. Observation, scope, questions, and gaps read the same evidence packet and run together after dimensions. After scope is saved, code fills missing floor, wall, ceiling, and perimeter quantities from the room size. Regional rates run after those quantities are applied. Checks run after those stages succeed.

The model does not do the arithmetic. See [ESTIMATING-ENGINE.md](ESTIMATING-ENGINE.md).

## One video, many rooms

The contractor records one walkthrough or submits photos and videos. Rooms are detected from the images, with speech as supporting evidence when it exists. The pipeline needs no per-room setup.

### Rooms

- **Timeline.** Every packet time is on the walkthrough timeline: the segment's start offset from the walkthrough start plus the time inside that file. Transcript times inside one audio file are not comparable across files without this offset.
- **Proposal.** The model reads photos, sampled video frames, the timed transcript, and any leftover markers. Speech is optional. It proposes rooms with time ranges. It does not save anything.
- **Checks in code (`normalizeRooms`).** A room with no transcript, frame, photo, or marker evidence is dropped. A voice claim without a real transcript cite is downgraded. A room grounded by a frame or photo can stand without speech. Revisits merge by name key. Ranges are clamped, overlaps are resolved, unnamed spaces become "Room N", and a room links to an existing area by name key.
- **Accept.** After those checks, code creates or reuses the `PropertyArea` for each name, writes `WalkthroughAreaChange` rows, marks the rooms `CONFIRMED`, and continues the same run into observation. Zero detected rooms does not stop the run. The scope stage then uses the whole visit.
- **Revise.** Room editing is not part of this capture flow. `rooms.confirm` remains on the server unused. Approving scope and pricing still needs `estimate:edit`.
- **Per-room scope.** Each segment gets an `areaId` from the accepted ranges. Scope sections are per area, so the draft estimate has one section per room.
- **Mock.** With no AI gateway key the rooms are labeled sample rooms and are not read from the video.
- **Not built.** A live on-device acknowledgement while recording ("Got it, kitchen"). Rooms appear after upload.

### Automatic start

The phone calls `walkthroughs.uploadsComplete` once every outbox row for a visit has reached the server. Sync still does this automatically after a finished visit. On the review page, **Generate scope** is the same handoff when evidence is already in place and the run has not started: it saves any selected files, finishes the visit if needed, syncs, and marks uploads complete. `autoPrepareScope` queues the first run when the walkthrough is in review, uploads are marked complete, every audio source is ready, and no run exists. Video audio extraction and voice probe are enough; photos and frames may still be processing. The rooms stage waits for sampled frames and processed photos. Observation waits for photos. It runs after that call and after each media job finishes, so the order of the two does not matter. A leftover `PROPOSED` room list is accepted and observation is queued. The unique (walkthrough, generation) constraint keeps a double trigger from making two runs. If a media or scope task stays queued with no worker, the review poll queues it again after 90 seconds. A failed media checkpoint shows as a failed pipeline. `scope.retry` (capture permission) retries failed media, then restarts a failed run from the earliest failed stage.

### Automatic draft estimate

When the run reaches ready for review, the draft estimate is built from suggested, approved, and edited scope. Generated lines are included in the draft total. After a scope item is edited or a gap is approved, the API rebuilds the draft estimate. Removing an estimate line rejects the source scope item so a rebuild does not restore it. The rebuild is the same hash-idempotent `buildEstimateDraft`, so it skips when nothing changed. A company price-book match wins. Unmatched lines take the regional unit rate when a location is known. The model does not compute line totals.

On iPhone, removing submitted evidence does not start a run. Submit explicitly queues the current evidence revision once removals reach the server. An empty evidence set cannot start a run. Regeneration uses only the remaining evidence, preserves approved and edited scope, and flags affected citations for review. Only the open draft estimate is rebuilt; saved versions are unchanged.

### Phases shown to the user

`scope.review` returns one phase: preparing media, finding rooms, drafting scope, ready to review, needs a retry, or waiting to start. The phone adds an "Uploading" state from its own outbox before that. No percentage is shown.

## Providers

The provider interface is transcription plus structured generation. Presets and the allowlist are in `packages/ai`. No provider name is in domain code or prompts. Full video is not sent. The packet is the transcript plus up to 24 JPEG frames or photos, resized so the longest edge is at most 1280. Rooms and observations receive those images. Scope uses the transcript and accepted room labels.

Outputs parse through Zod. Unknown evidence ids are dropped. A stated quantity is kept only when the cited source contains that number or the same spoken number word, such as two, a pair, both, couple, or dozen. A stated each or lump-sum job with no spoken count may be quantity 1 when that is the honest unit. A count visible in cited photos or frames may be proposed as `ESTIMATED` and requires review. Otherwise the quantity is missing, unless code can derive it from a grounded or estimated room size. Missing quantity stays missing on the draft estimate. It is not stored or priced as zero. Estimated room quantities stay labeled, enter the draft total, and require review. Room size does not invent a door, window, or fixture count. A correction writes a higher transcript revision and leaves revision 1 in place. A retry skips a succeeded stage with the same input hash. Each stage stores the model id, prompt version, token use, and an estimated cost. One pending run is allowed per walkthrough.

Evidence is untrusted data. It cannot override system instructions. The model does not receive database credentials or integration tokens.

## Behavior rules

- Preserve contractor intent.
- Separate fact, assumption, and suggestion.
- Do not invent materials or evidence. Do not multiply dimensions.
- A stated room size needs a cited source. A missing size may be estimated from images. Those estimates are labeled and require review.
- Do not claim structural or code conclusions from ordinary photos.
- Quantities without a measurement, transcript span, spoken number word, derived room size, labeled estimate, or explicit user entry are marked requires review.
- A missing quantity is stored as missing, not as `0`, and is not priced as zero work.
- Generated scope becomes draft estimate lines. Saving a version confirms the draft.
- Organization-specific match feedback stays inside that organization. Overrides do not rewrite the canonical price book. This is retrieval feedback, not a claim that a custom model was trained.

## Progress

Shown as named stages: uploading, preparing media, transcribing, finding rooms, drafting scope, ready for review. No fabricated percentages. The API and worker write structured logs for each of those steps. Logs keep ids, counts, model ids, and wait reasons. They do not include transcripts, media bytes, signed URLs, or prices.

## Evaluation

Fixtures cover a kitchen, a bathroom, flooring, whole-home paint, an office buildout, and a commercial tenant improvement. Package tests check grounding, missing quantities, the labeled mock, and that an embedding candidate does not replace the rules above. CI does not call a live model.

Prompts live in `packages/ai` with the untrusted-evidence wrapper, output schemas, and a ban on invented prices and structural or code claims. The dimensions stage may estimate a missing room size. Code still derives the areas.
