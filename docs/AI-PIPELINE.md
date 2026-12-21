# AI pipeline

**Status:** In the repo. `packages/ai` and the `ai.scope` task cover transcription, observations, scope, questions, gaps, and checks. An empty `AI_GATEWAY_API_KEY` uses the labeled mock and does not call a provider. A live gateway run was not made. Trigger.dev is not deployed. See [adr/0008-ai-gateway-and-byok.md](adr/0008-ai-gateway-and-byok.md).

## Stages

1. Media preparation — validate, extract audio, sample frames, align timestamps to room transitions
2. Transcription — keep the original; corrections do not destroy it
3. Observation extraction — transcript, frames, photos, notes, measurements, user room labels
4. Scope generation — confirmed work separate from suggested work
5. Clarification — questions that change price or scope, not questions the evidence already answers
6. Price book matching — deterministic filters in `packages/estimating`. An embedding candidate is accepted by the matcher and is not called yet
7. Estimate draft — approved scope only, snapshotted in the API transaction. `estimate.draft` repeats that function and skips when the scope hash is unchanged
8. Quality review — duplicates, missing quantities, conflicting measurements, unanswered critical questions, unsupported assumptions, unknown evidence

The model does not do the arithmetic. See [ESTIMATING-ENGINE.md](ESTIMATING-ENGINE.md).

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

Shown as named stages: uploading, preparing media, transcribing, identifying work, organizing scope, matching pricing, preparing estimate, ready for review. No fabricated percentages.

## Evaluation

Fixtures cover a kitchen, a bathroom, flooring, whole-home paint, an office buildout, and a commercial tenant improvement. Package tests check grounding, missing quantities, the labeled mock, and that an embedding candidate does not replace the rules above. CI does not call a live model.

Prompts live in `packages/ai` with the untrusted-evidence wrapper, output schemas, and a ban on invented measurements, prices, and structural or code claims.
