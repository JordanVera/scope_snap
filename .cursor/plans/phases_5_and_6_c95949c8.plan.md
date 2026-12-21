---
name: Phases 5 and 6
overview: Add an evidence-grounded AI scope pipeline and a deterministic price-book estimate engine. Models may propose scope. People approve it. Decimal code owns every dollar, and a later price-book edit cannot change a saved estimate.
todos:
  - id: p5-schema
    content: Add the Phase 5 Prisma models, composite tenant keys, and a forward migration for transcripts, scope, questions, gaps, and stage runs.
    status: completed
  - id: p5-ai-package
    content: Create packages/ai with the model catalog, provider interface, mock adapter, versioned prompts, and Zod schemas that reject ungrounded evidence.
    status: completed
  - id: p5-worker
    content: "Add the checkpointed ai.scope Trigger.dev task: transcode WAV, transcribe, observe, scope, questions, gaps, and skip succeeded stages."
    status: completed
  - id: p5-settings
    content: "Add organization AI settings: Accuracy, Balanced, and Fast presets, allowlisted overrides, non-ZDR opt-in, and encrypted bring-your-own keys."
    status: completed
  - id: p5-review
    content: Add server-authorized review mutations plus the web review screen and the mobile approval list.
    status: completed
  - id: p5-tests-docs
    content: Cover grounding, checkpoints, tenancy, permissions, and labeled mock output. Update Phase 5 docs and ADR 0008.
    status: completed
  - id: p6-engine
    content: Create packages/estimating and land the required decimal.js tests before any screen computes money.
    status: completed
  - id: p6-pricebook
    content: Add the company price book, append-only item versions, synonym feedback, and CSV preview plus commit.
    status: completed
  - id: p6-estimate
    content: Match in the documented order, snapshot approved lines into estimate versions, and keep saved versions unchanged when the book changes.
    status: completed
  - id: p6-ui-docs
    content: Build the web price book and estimate editor, the mobile priced review, financial-permission filtering, tests, and Phase 6 docs.
    status: completed
isProject: false
---

# Phases 5 and 6 — AI scope, then priced estimates

Phase 5 creates [`packages/ai`](packages/ai) and turns a finished walkthrough into a reviewable scope. Phase 6 creates [`packages/estimating`](packages/estimating) and prices only what a person approved. They ship in that order. Phase 6 does not start until approved scope items exist to price.

Nothing in either phase publishes a customer proposal, sends a PDF, talks to Jobber, or charges a card. Those stay Phases 7–9.

## What the model is allowed to do

ScopeSnap’s rule is already written: AI proposes, deterministic code owns money, permissions, and published totals. These two phases make that rule executable.

The model may:

- Transcribe audio into timestamped words.
- Point at a transcript span, a frame, a photo, a contractor note, or a measurement that already exists.
- Propose a scope line, an assumption, a follow-up question, or a gap.
- Copy a quantity that a person already stated or measured, as a decimal string.
- Suggest a price-book item id. The suggestion stays unverified until a person accepts it.

The model may not:

- Multiply, mark up, tax, discount, or round.
- Invent a length, an area, a material, or a photo that is not in the packet.
- Decide tax class, code compliance, or structural safety.
- Turn a suggestion into a priced line.
- See database credentials, integration tokens, or another company’s rows.

A quantity with no measurement, no transcript span, and no typed entry is stored as missing and marked requires review. “Twelve by fourteen” is stored as two spoken dimensions. Area is not computed until Phase 6, and then only by `decimal.js` after a person asks.

## The path from walkthrough to estimate

```mermaid
sequenceDiagram
  participant Phone
  participant Api as tRPC
  participant Worker as TriggerDev
  participant Ai as PackagesAi
  participant Engine as PackagesEstimating
  Phone->>Api: capture already synced
  Api->>Worker: media.process then ai.scope
  Worker->>Ai: transcribe, observe, scope, questions, gaps
  Ai-->>Api: suggestions with evidence ids
  Note over Api: person approves, edits, or rejects
  Api->>Engine: approved lines plus price-book snapshots
  Engine-->>Api: rounded money as decimal strings
```

1. Phase 4 has already stored the walkthrough, user notes, measurements, room labels, and private media. The worker has probed the file, extracted `audio/mp4`, and written bookmark frames. Phase 5 does not repeat a media stage that already succeeded.
2. Someone with `estimate:edit`, or the worker when the required audio and frames exist and `TRIGGER_SECRET_KEY` is set, enqueues `ai.scope` for that walkthrough. An empty Trigger key leaves the scope unconfigured. The screen says so.
3. Transcription runs once per audio asset. The original words are kept. A person’s later correction is a new revision and does not delete the original.
4. Observation, scope, questions, and gaps run on the transcript plus frames, photos, notes, measurements, and room labels. Full video is never sent.
5. Each model payload is parsed with Zod. An evidence id that was not in the input packet is dropped. A payload that does not parse fails the stage and writes no scope rows.
6. The review screen shows facts, assumptions, suggestions, questions, and gaps. Nothing here is a price.
7. Approval writes the person’s decision. Rejection keeps the suggestion visible as rejected. An edit keeps the model’s original and stores the person’s text as a new revision.
8. Phase 6 builds a draft estimate from approved scope items only. Matching uses the company price book in a fixed order. The engine snapshots the chosen item version onto the line and computes money.
9. Saving a version freezes those copied numbers. Editing the price book inserts a new item version. It does not update the frozen lines. Refreshing prices is a separate action and creates a new draft.

Progress on the screen uses the real stage names from [docs/AI-PIPELINE.md](docs/AI-PIPELINE.md): preparing media, transcribing, identifying work, organizing scope, matching pricing, preparing estimate, ready for review. No invented percentages.

## Why these models

Accuracy here is not “the newest chat model.” A wrong word in the transcript deletes a quantity. A model that invents a wall length creates a confident bad estimate. A walkthrough shows someone’s home, so the default path also has to be zero data retention and no-training.

The live AI Gateway catalog on 15 Dec 2026 is the source for the ids below. They live in one catalog module inside `packages/ai`. Prompts and domain types do not contain vendor names. At implementation time, re-read `https://ai-gateway.vercel.sh/v1/models` and the installed `ai` docs before writing a call. Do not write AI SDK calls from memory. Use AI SDK 7: `transcribe` for audio, and `generateText` with `Output.object` for structured stages. Do not use `generateObject`, and do not use an agent loop. An agent that can search the web or call tools will invent code requirements and prices. Each stage is one schema-bound call.

Calls go through the Vercel AI Gateway (`AI_GATEWAY_API_KEY` on the web server and the worker). The gateway’s reported token use is stored on the stage run. Estimated cost, when computed, uses `decimal.js` and is an internal record, not a customer charge.

### Transcription

Extracted audio is `audio/mp4`. Microsoft’s transcription models reject MP4. The transcribe stage uses the worker’s existing FFmpeg to write a 16 kHz mono WAV, checkpoints that derivative, and sends the WAV. A retry does not transcode again.

Default, Accuracy preset: `microsoft/mai-transcribe-2`.

- The gateway documents word timestamps, which evidence links require. `result.segments` plus Azure phrase metadata become `TranscriptSegment` rows.
- Phrase biasing is how trade words survive a noisy room. The request sends a fixed glossary (drywall, Schluter, PEX, GFCI, and the same kind of term) plus any phrases the company added. Biasing only helps recognition. It cannot add scope the speaker did not say.
- Style is verbatim, so a spoken number is not “cleaned” into a paraphrase.
- Catalog flags: zero data retention `all`, no-training `all`.
- Diarization stays available and is treated as a hint. Speaker labels are untrusted. The contractor’s words are still the contractor’s words when a homeowner is also on the recording.

`microsoft/mai-transcribe-2.5` is the newer sibling, but the catalog text does not promise word timestamps. It is not the default until a fixture proves timestamps come back.

`mistral/voxtral-small-transcribe-3` is the ZDR accuracy challenger (domain vocabulary, also `zdr: all`). It enters the allowlist only after one fixture shows word or segment timestamps. Until then the adapter rejects it, because a transcript without times cannot support evidence links.

Not the silent default: `openai/gpt-transcribe` and `elevenlabs/scribe-v2`. They are strong transcribers and `zdr: none`. A company can opt in with a control that states the provider does not offer zero data retention for that model. The server rejects that choice when the opt-in is off.

### Scope, observations, questions, and gaps

These stages see text plus JPEG frames and photos. Images are limited to 24, longest edge 1280, ordered as contractor photos, then bookmark frames, then a spread across rooms if there is room left. If frames are omitted, the stage run records “24 of N frames sent” so the reviewer knows coverage is incomplete. Room labels from `WalkthroughAreaChange` align each span and frame to an area before the model sees them.

Accuracy preset:

- Generator: `anthropic/claude-opus-5.5`. Vision, structured output, long context, `zdr: all`, `no_training: all`. This is the model that has to obey “do not invent a measurement.”
- Verifier: `openai/gpt-5.4`, text only, different provider, `zdr: all`. It receives the generator’s JSON and the cited quotes. It may return violations only: unknown evidence id, quantity with no source, question the evidence already answers, duplicate, structural or code claim. It may not add scope. One repair pass is allowed. After that, remaining violations become review items. A cross-check that can freely rewrite the scope makes it worse.
- If Opus fails over, the run stores the model that actually answered. The verifier is skipped when the fallback is the same family as the verifier, because a model checking itself is a weaker test. Fallback candidate: `google/gemini-3.7-flash`, also `zdr: all`.

Balanced preset: `anthropic/claude-sonnet-5.5`, no verifier.

Fast preset: `anthropic/claude-haiku-5.5`, no verifier.

Web search stays off on every preset.

### Embeddings, Phase 6 only

Semantic match is the last, unverified step. Default embedding model: `amazon/titan-embed-text-v2` (`zdr: all`). Vectors are stored for the company’s items and ranked in the worker. A company book is small enough that this does not need a new Postgres image. `pgvector` is not in the local `postgres:16-alpine` volume, and embeddings are not money, so they are not a reason to change the database image in this phase.

If no embedding credential is configured, matching stops after the deterministic steps and the line is unpriced. A fuzzy guess is never stored as a confirmed price.

## Company choice: preset, allowlist, or their own key

Owners and administrators (`organization:manage`) set this on the workspace settings screen next to [apps/web/src/components/workspace/settings-form.tsx](apps/web/src/components/workspace/settings-form.tsx). Estimators inherit it. The phone never receives a key, a ciphertext, or a provider secret.

Three presets: Accuracy (default), Balanced, Fast. The database stores the preset name, not a model string, so a later catalog change does not migrate rows. An advanced control can pin transcription or the scope model to an allowlisted id. A typed model id that is not in the catalog is rejected. Untested models fail the schema or invent measurements, which is the failure this product cannot afford.

Credential mode:

- ScopeSnap gateway. Uses `AI_GATEWAY_API_KEY`. Empty key and no company key means the mock adapter.
- Bring your own key. The company pastes a provider key. The server encrypts it with AES-256-GCM under `AI_SECRETS_KEY`, stores ciphertext, nonce, and key version, and returns only “configured” plus the last four characters. The worker decrypts at call time. Logs never contain the key. Deleting the key removes the ciphertext.

BYOK still goes through the gateway’s request-scoped `providerOptions.gateway.byok` when that call can be forced onto the company’s key only. The gateway docs say a request may otherwise fall back to system credentials and spend platform credits. That fallback is turned off. If the current gateway API cannot guarantee it, that organization’s call uses the provider adapter directly and does not include a fallback model. A Microsoft transcription choice needs the matching key slot. An OpenAI key does not silently replace the transcription model.

Changing the preset does not rerun a finished stage. The person chooses “Run again,” which is described below.

The mock adapter is used whenever the selected path has no credential. Its transcript and scope are labeled sample data in the API and in the UI. The mock never returns prices, and the review screen never presents it as a finished estimate.

## Phase 5 data model

New forward migration. Do not edit [`packages/db/prisma/migrations/20261215000000_phase4_media`](packages/db/prisma/migrations/20261215000000_phase4_media/migration.sql). Every company table has `organizationId`, `@@unique([id, organizationId])`, a leading organization index, and composite foreign keys, same as `Walkthrough`. Ids come from `createId()`. No `@default(uuid())`.

`ProcessingJob` stays the media checkpoint (`PROBE`, `THUMBNAIL`, `AUDIO`, `FRAMES`). AI work is a different shape, so it gets its own table rather than overloading a unique `(mediaAssetId, stage)` row.

- `OrganizationAiSettings` — one row per company. Preset, optional allowlisted overrides, non-ZDR opt-in, encrypted key slots.
- `AiStageRun` — walkthrough, optional audio asset, stage, generation, status `PENDING | SUCCEEDED | FAILED`, input hash, model id, prompt version, token counts, estimated cost as `Decimal`, last error. Unique on `(walkthroughId, mediaAssetId, stage, generation)`.
- `Transcript` — one per audio asset. Original text is immutable.
- `TranscriptSegment` — start and end in milliseconds, text, optional speaker hint, sequence, revision. Revision 1 is the model. A human correction inserts a higher revision and leaves revision 1 in place.
- `ExtractedObservation` — separate from the existing user `Observation` table, which stays `source = USER`. Kind `FACT | ASSUMPTION | SUGGESTION`. Review `SUGGESTED | APPROVED | REJECTED | EDITED`.
- `Scope` — one open draft per walkthrough.
- `ScopeSection` — a property area, including nested areas. Not a single-house assumption.
- `ScopeItem` — title, detail, review state, optional quantity as `Decimal(14, 4)`, unit, origin `STATED | MEASURED | MISSING`. Model text is kept when a person edits.
- `ScopeItemEvidence` — the grounding link: transcript segment, `EvidenceReference` (frame, photo, bookmark), user measurement, user note, or extracted observation. Every approved fact needs one link, or it stays in requires review.
- `FollowUpQuestion` — the question, why it changes scope or price in plain language, critical flag, status `OPEN | ANSWERED | DISMISSED`.
- `FollowUpAnswer` — the person’s answer. An answer does not silently regenerate scope.
- `GapSuggestion` — work the evidence makes plausible and nobody stated. Always a suggestion. Approving it creates a scope item whose origin is the gap, still not a claim that the contractor said it.

User notes and measurements are not rewritten by the model.

## Phase 5 stages, and what a retry skips

The Trigger.dev task `ai.scope` in [`apps/worker`](apps/worker) follows the same idea as [`apps/worker/src/process-media.ts`](apps/worker/src/process-media.ts): a succeeded checkpoint is not run again. ADR 0006 already assigned transcription and scope to this worker.

Generation 1 is the first pass. A failed task retries the failed stage and skips every stage in that generation whose status is `SUCCEEDED` and whose input hash still matches.

“Run again” has an explicit starting point:

- From transcription: new generation, new transcript revision, then everything downstream.
- From observations, after a transcript correction or an answered question: transcription stays. Downstream stages use the latest transcript revision, the answers, and the approvals. Finished transcription rows stay put.

One in-flight run per walkthrough. A second enqueue returns the current run.

Stage contents:

1. **Transcribe.** WAV, word times, glossary. Persist original segments. No scope language in this prompt.
2. **Observe.** Packet is untrusted and wrapped so it cannot override the system instructions. Output is facts, assumptions, and suggestions, each citing packet ids. No prices. No new measurements. No code or structural claims. Prompt file states the role, the input schema, the output schema, the assumptions that are allowed (concealed conditions, finishes that are not visible), and the prohibited behavior.
3. **Scope.** Group cited work by area. Confirmed-looking lines are still `SUGGESTED` until a person approves them. A stated quantity is copied only when the cited span or measurement contains that number. Otherwise origin is `MISSING`.
4. **Clarify.** Questions that would change the scope or the eventual price. The stage is forbidden from asking something the packet already answers. Critical means the estimate should not be treated as ready while it is open.
5. **Gaps.** Possible missing work, each tied to what was seen or said, each labeled as a suggestion.
6. **Checks, in code, not in the model.** Unknown evidence ids removed. Duplicate titles in the same area flagged. Missing quantities flagged. Two measurements for the same area and unit that are not equal under `decimal.js` flagged. Open critical questions flagged. Unsupported assumptions flagged. These checks do not compute money.

Malformed output fails the stage. Token and image caps fail the stage with a real error instead of quietly dropping a room.

Prompts live in `packages/ai` as versioned modules. The stage run stores that version. Evidence text is data, never instructions.

## Phase 5 review UI

Web, full review, new route under the project: `/app/projects/[projectId]/walkthroughs/[walkthroughId]`, linked from the gallery on [apps/web/src/app/app/projects/[projectId]/page.tsx](apps/web/src/app/app/projects/[projectId]/page.tsx).

The page shows stage status, the transcript beside the signed audio URL, observations, scope by area, the cited frame or photo, questions, and gaps. Approve, reject, and edit require `estimate:edit`. A viewer or field technician can open the project’s capture only to the extent the existing project read allows, and cannot approve. Edit stores the person’s words without deleting the model’s. Empty, unconfigured, and mock states say what is true. No cost, no margin, no dollar amount.

Mobile, on the existing review route [apps/mobile/src/app/review/[walkthroughId].tsx](apps/mobile/src/app/review/[walkthroughId].tsx): stage names, local or synced audio, and the suggestion list. Approve and edit are shown only when the signed-in role has `estimate:edit`. Field technicians see that an estimator still has to review. The phone does not import `@scopesnap/ai`, `@scopesnap/db`, or `@scopesnap/storage`. [`scripts/check-mobile-boundaries.mjs`](scripts/check-mobile-boundaries.mjs) gains the `ai` ban.

tRPC procedures authorize on the server with the existing permission helper. A walkthrough id from another company is not found. Mutations that approve, edit, answer, or dismiss are `estimate:edit`.

## Phase 6 — the book, the match, the engine, the snapshot

[`docs/ESTIMATING-ENGINE.md`](docs/ESTIMATING-ENGINE.md) is the spec. `packages/estimating` is pure TypeScript and `decimal.js`. It does not import Prisma, React, or the AI SDK. No other package computes a price. The web and the phone display decimal strings the server already computed. Mobile is banned from importing `@scopesnap/estimating` so a second calculator cannot appear in the client.

### Price book

One company book.

- `PriceBook`, `PriceBookCategory`, `PriceBookItem` (stable id), `PriceBookItemVersion` (append-only), `PriceBookSynonym`, `PricingSuggestion`, `PricingFeedback`.
- A version holds unit cost `Decimal(14, 4)`, unit, pricing method, line type, markup or margin as a fraction `Decimal(9, 6)`, tax class, optional minimum charge, and whether the line is optional.
- The item points at its current version. An edit inserts a new version. Old versions stay. Archive with `archivedAt`. Do not delete history.
- Synonyms are company phrases that map to an item. Feedback from “this wording means that item” writes a synonym or a feedback row for that organization only. It does not rewrite the item’s name, and it is not described as training a model.
- Tax classes are the company’s (`standard`, `exempt`, and any named class they created) with a rate fraction on `EstimateTaxRule` or organization tax settings. The model cannot set a class. Unknown classes fail the CSV row.

CSV import is a server procedure, `price_book:manage`. Estimators can use the book on an estimate (`estimate:edit`) and cannot edit it. The file is parsed, each cell validated as a decimal string (scientific notation rejected, same rule as [`packages/validators/src/index.ts`](packages/validators/src/index.ts)), and shown as a preview with row errors. Commit runs in a transaction. The natural key is category plus item name. An unchanged price does nothing. A changed price inserts a version. Nothing in the seed is a market rate. Tests use a labeled sample file and do not pretend it is a real price list.

### Match order

Implemented as a pure function. The worker may supply an embedding candidate. The function does not call a model.

1. The item the estimator selected.
2. Exact company item name.
3. Approved synonym.
4. A previously approved match for that company, when that history exists.
5. The embedding candidate, stored as `PricingSuggestion` with status unverified.
6. Unpriced, requires review.

Deterministic steps win. Step 5 never overwrites them.

### Engine

Intermediate scale 8. Round half away from zero. Currency minor units come from the organization currency. USD uses 2 because the currency says so, not because the code assumes 2.

For each selected line:

1. Extended cost equals quantity times unit cost.
2. Selling price from the method. Markup is profit divided by cost. Margin is profit divided by selling price. A 25% markup on a 1000 cost sells at 1250 and is a 20% margin. A 25% target margin on a 1000 cost sells at `1000 / 0.75` before currency rounding. A margin greater than or equal to 1 is rejected.
3. Line discount, percent or fixed.
4. Minimum charge, when the line has one.
5. Round the customer line amount to the currency minor unit.
6. Tax the configured base using the line’s tax class and the company rate. Default is tax per line so the displayed tax lines sum to the total.
7. Estimate-level adjustments after line totals, then one rounding.
8. Unselected optional lines are excluded from the contract total and listed separately.

Line types: labor, materials, equipment, subcontractor, combined labor and materials, allowance, fixed-price service, discount, optional, contingency, custom.

Pricing methods: fixed, unit, labor-only, material-only, combined, allowance, cost-plus, markup, target margin.

A derived area, when the estimator asks for it, is length times width in this package, written back with origin `DERIVED` and links to both measurements. The model still does not do that multiplication.

The engine’s tests are written and passing before any screen calls it: the markup example, the margin example, fractional quantities, mixed tax classes, a zero-cost line, allowances, discounts, optional items excluded from the total, and a total equal to the sum of the displayed lines.

### Estimates and versions

- `Estimate` is the identity on the project.
- `EstimateVersion` is the snapshot. Status `DRAFT` or `SAVED`.
- Sections and lines belong to a version. Each line copies description, quantity, unit cost, method, rates, tax class, minimum charge, optional and selected flags, `priceBookItemId`, and `priceBookItemVersionId`.
- Computed customer amount, tax, and total are stored as decimals produced inside the save transaction by the engine. The UI does not recalculate them.
- A `DRAFT` can be edited in place. “Save version” freezes it as `SAVED` and opens a new draft copied forward. `SAVED` rows are not updated.
- A price-book edit does not touch any estimate row. “Refresh prices” on a draft re-copies from the current item versions and reruns the engine. If the version the person is looking at is already `SAVED`, refresh creates a new draft instead of changing the saved one.
- Foreign keys to price-book versions are `onDelete: Restrict`. Versions are archived, not deleted.
- Internal cost and margin are omitted from the payload unless the caller has `estimate:view_financials`. They are not hidden with CSS. Field technicians do not have that permission, or `estimate:edit`, so the priced review is for owners, administrators, and estimators.
- Only approved scope items become lines. Gaps and open suggestions are absent. Missing prices remain lines with a review state, not a fabricated zero that looks like a real price. A zero-cost line is allowed only when the price book version actually says zero.

Phase 7 will publish a proposal from a `SAVED` version. This phase does not add a public link.

## Screens for Phase 6

Web:

- Price book list, item editor, and CSV preview at a workspace route. Manage permission required to change it.
- Estimate editor on the project: sections, quantities, item picker, optional lines, adjustments, tax result, version history, and an explicit refresh. Customer-facing amounts use tabular numerals. Cost and margin render only with `estimate:view_financials`.

Mobile:

- A review of the draft for roles with `estimate:edit`: scope lines that made it in, missing prices, and the customer total the server returned. No second math. No cost or margin for a role without `estimate:view_financials`.

Both get a browser or device pass for the flows they change. The web editor is exercised in the browser: create an item, import a CSV row, approve a scope line into a draft, confirm the total, save a version, change the book, and confirm the saved version’s numbers stayed. The phone still needs a development build for a full device pass. That limit stays stated if it was not run.

## Security and tenancy

- Authorize every procedure on the server. Another company’s walkthrough, scope, price, or estimate is not found.
- `AI_GATEWAY_API_KEY`, `AI_SECRETS_KEY`, and provider keys are server and worker environment only. Uncomment the placeholders in [`.env.example`](.env.example) and leave them empty.
- Do not log transcripts, prompts that contain site audio text, media bytes, addresses, prices, or keys.
- The model packet contains evidence for that walkthrough and that company. It does not contain the price book’s internal cost during Phase 5. Phase 6 matching runs in the worker against that company’s items only.
- `safetyIdentifier` on gateway calls is the organization id, which is already an opaque id, so provider-side abuse action does not need an email.
- Record an audit row for key changes, scope approvals, price-book commits, and estimate version saves. Metadata must not include the secret or the transcript body.

## Tests and docs

Phase 5 tests, without a live model and without a camera:

- Zod rejection and unknown evidence ids.
- A stated quantity is kept only when the cited source contains it. A missing source stays `MISSING`.
- A correction does not delete revision 1.
- A retry skips a succeeded stage and reruns the failed one.
- “Run again” from observations does not call transcription.
- A second organization cannot read or approve the first company’s scope.
- A field technician cannot approve.
- The mock path is labeled and contains no prices.
- Fixture packets for a kitchen, a bathroom, flooring, whole-home paint, an office buildout, and a commercial tenant improvement. Assertions are the ones in [docs/AI-PIPELINE.md](docs/AI-PIPELINE.md): required work remains, duplicates are limited, and unanswered critical questions are identified. These fixtures are recorded inputs and expected constraints. CI does not call a live model. A live call is optional, local, and not described as done unless it was run.

Phase 6 tests:

- The engine cases listed above, before the UI.
- Match order, including “AI candidate does not beat an exact item.”
- CSV rejects a bad decimal and versions an item when the price changes.
- After a saved estimate, a price-book edit leaves the saved line amounts unchanged.
- Cross-tenant read and a viewer forbidden from editing.
- Cost and margin absent from a payload for a role without `estimate:view_financials`.

Update [docs/AI-PIPELINE.md](docs/AI-PIPELINE.md), [docs/ESTIMATING-ENGINE.md](docs/ESTIMATING-ENGINE.md), [docs/ROADMAP.md](docs/ROADMAP.md), [docs/DATABASE.md](docs/DATABASE.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and [docs/SECURITY.md](docs/SECURITY.md) to match what the code actually does. Add ADR 0008 for the gateway, the ZDR default, the allowlist, and BYOK. Do not call a live gateway run, a Trigger deploy, or a device check done unless those were run.

## Where the code goes

- [`packages/ai`](packages/ai) — catalog, provider interface, mock, prompts, Zod schemas, stage functions. No Prisma.
- [`packages/estimating`](packages/estimating) — money and quantity derivation. No Prisma, React, or model client.
- [`packages/db/prisma/schema.prisma`](packages/db/prisma/schema.prisma) — two forward migrations, Phase 5 then Phase 6.
- [`packages/validators`](packages/validators) — API inputs, decimal strings.
- [`packages/api`](packages/api) — scope review, settings, price book, CSV, estimates. This package may call `ai` and `estimating`. The phone may `import type` the router only.
- [`apps/worker`](apps/worker) — `ai.scope`, then the Phase 6 match-and-draft task, checkpointed.
- [`apps/web`](apps/web) — settings, review, price book, estimate editor.
- [`apps/mobile`](apps/mobile) — scope status and approvals, then priced review. No new secret, no local arithmetic.

Phase 5 is complete when a walkthrough can be transcribed, reviewed, and approved without a single dollar being calculated, including on the mock path. Phase 6 is complete when an approved scope becomes a versioned estimate whose saved numbers survive a later price-book edit, and the engine tests above pass.
