# AI pipeline

**Status:** Planned. Not implemented. No provider is called. When this is built, missing credentials use a mock adapter that is labeled in the UI. A mock is never presented as a real estimate.

## Stages

1. Media preparation — validate, extract audio, sample frames, align timestamps to room transitions
2. Transcription — keep the original; corrections do not destroy it
3. Observation extraction — transcript, frames, photos, notes, measurements, user room labels
4. Scope generation — confirmed work separate from suggested work
5. Clarification — questions that change price or scope, not questions the evidence already answers
6. Price book matching — deterministic filters first, semantic search when the index exists
7. Estimate draft — structured lines from validated quantities and matched prices
8. Quality review — duplicates, missing quantities, missing prices, conflicting measurements, unanswered critical questions, unsupported assumptions

The model does not do the arithmetic. See [ESTIMATING-ENGINE.md](ESTIMATING-ENGINE.md).

## Providers

Interfaces, selected by environment: transcription, text, vision, embeddings, structured generation. No provider name in domain code or prompts. Full-video input is not assumed. Transcript plus frames is the portable path.

Outputs must parse through Zod. Malformed output is rejected. Recoverable calls retry. Each job stores model, prompt version, token use, and an estimated cost. Token and stage limits are bounded. Duplicate job execution is prevented by the processing job id.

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

Fixtures, when the pipeline exists, cover a kitchen, a bathroom, flooring, whole-home paint, an office buildout, and a commercial tenant improvement. Tests check that required work remains, duplicates are limited, and unanswered questions are identified. Subjective demos are not the only check.

Prompts will live in the repo with role, input schema, output schema, allowed assumptions, evidence rules, and prohibited behavior.
