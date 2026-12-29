---
name: Estimate accuracy and review
overview: Stop missing quantities from becoming 0, recover spoken and honest count/lump-sum quantities, compact mobile estimate lines, and put iPhone evidence plus the draft estimate on one review page.
todos:
  - id: nullable-missing-qty
    content: Make estimate line quantity nullable; persist/display/price missing quantity as missing, not 0; repair open drafts
    status: pending
  - id: ground-spoken-counts
    content: Ground spoken number words, honest lump-sum/each 1, and labeled photo-estimated counts without inventing room-size counts
    status: pending
  - id: compact-line-ui
    content: 'Compact mobile estimate rows: drop Needs review pill and Remove button; add 48pt ellipsis menu with Edit/Remove'
    status: pending
  - id: iphone-combined-review
    content: Show iPhone evidence and draft estimate on one page; keep submit/add/remove/loader; hide top bar over pipeline loader
    status: pending
  - id: docs-and-tests
    content: Update AI-PIPELINE and ESTIMATING-ENGINE docs; add grounding, draft-build, and mobile/web display tests
    status: pending
  - id: verify-review-paths
    content: Run tests and verify iPhone and Android estimate review paths without claiming a device recording test
    status: pending
isProject: false
---

# Estimate accuracy and review UI

AI still proposes. Code still owns money, grounding, and published totals. The model still does not multiply dimensions. Room length/width/height still derive floor SF, ceiling SF, wall SF, and perimeter LF in [`packages/estimating`](packages/estimating).

## Current gaps

- [`packages/ai/src/quantity.ts`](packages/ai/src/quantity.ts) keeps a quantity only when the cited transcript contains that digit string. Spoken `"two"` does not match model `"2"`.
- [`packages/api/src/services/estimate.ts`](packages/api/src/services/estimate.ts) writes `item.quantity?.toString() ?? "0"` onto draft lines. [`EstimateLineItem.quantity`](packages/db/prisma/schema.prisma) is `NOT NULL`, so missing and true zero collapse. Reprice then multiplies by 0.
- [`packages/estimating/src/apply-quantities.ts`](packages/estimating/src/apply-quantities.ts) already refuses to invent door/window counts from room size, but it also clears `ESTIMATED` count quantities.
- iPhone [`evidence-review.tsx`](apps/mobile/src/capture/evidence-review.tsx) navigates from EvidenceGrid to a separate Scope review screen. Android [`review-screen.tsx`](apps/mobile/src/capture/review-screen.tsx) already shows evidence and the draft estimate together.
- [`priced-review.tsx`](apps/mobile/src/capture/priced-review.tsx) uses tall cards, a Quantity/Unit/Unit price bar, a Needs review pill, and a full-width Remove line button.

```mermaid
flowchart TD
  transcript[Cited transcript or measurement]
  photos[Cited photos or frames]
  classify[classifyQuantity]
  rooms[applyRoomQuantity]
  draft[buildEstimateDraft]
  price[reprice]
  ui[Mobile and web display]
  transcript --> classify
  photos --> classify
  classify --> rooms
  rooms --> draft
  draft --> price
  price --> ui
```

## 1. Missing quantity stays missing

Make draft quantity nullable end to end. Do not persist or display `0` when the real quantity is unknown. A true contractor-entered `0` stays `0`.

- Add a forward-only Prisma migration: `EstimateLineItem.quantity` becomes `Decimal?`. On **open drafts only**, set quantity to `NULL` where the linked scope item quantity is null. Leave saved versions unchanged.
- In `buildEstimateDraft`, store `null` instead of `"0"`. Keep `requiresReview` when quantity is missing, origin is `MISSING`/`ESTIMATED`, or citations were affected.
- In `reprice`, skip lines with null quantity the same way unpriced lines are skipped: `customerAmount`, `extendedCost`, and `taxAmount` stay null. Missing quantity must not enter the total as zero work.
- Present `quantity: string | null` through [`packages/validators/src/estimate.ts`](packages/validators/src/estimate.ts), `toEstimateView`, and [`review-presenter.ts`](apps/mobile/src/capture/review-presenter.ts).
- Display: mobile shows a missing quantity as `—` or “Quantity missing”, not `0`. Amount stays “Needs a price” / unpriced when the line cannot be priced. Web [`estimate-editor.tsx`](apps/web/src/components/workspace/estimate-editor.tsx) does the same in the qty column and edit field. Empty edit stays empty; saving a line still requires a real decimal when the contractor confirms a quantity.
- Hash-idempotent rebuild must not leave old draft `0`s in place: the data migration plus writing `null` on the next draft build covers existing open drafts.

## 2. Recover quantities the contractor actually stated

Extend [`classifyQuantity`](packages/ai/src/quantity.ts) and the scope prompt. Code still never multiplies.

**Spoken counts.** After the existing digit/measurement match, parse cited transcript number words and compare them to the model quantity:

- digits already work (`"I have 2 doors"`)
- number words: one through twenty, plus thirty/forty/… as needed for counts
- `a pair`, `both`, `couple` → 2
- `dozen` → 12
- Keep the cited-source rule: the spoken form must appear in the cited span. `"two doors"` + model `"2"` + unit `each`/`ea` + painting door trim → quantity `2`, origin `STATED`.

**Lump-sum / each service.** If the cited transcript states the job (`"Remove the contents and reset them"`) and no count is spoken, set quantity `1` only when the honest unit is each/lump-sum/explicit service. Do not invent a room-size quantity. Do not apply this to door, window, or fixture **count** lines.

**Photo counts.** If the contractor did not state a count, the model may propose a count only when photos/frames are cited. Store origin `ESTIMATED`, `requiresReview: true`. Never label it `STATED`. Code cannot see the image; it only accepts a cited visual proposal and labels it.

**Room geometry.** Keep [`applyRoomQuantity`](packages/estimating/src/apply-quantities.ts) from filling count/explicit lines from floor/wall/ceiling/perimeter. Change the count branch so a labeled `ESTIMATED` count is kept for review instead of being cleared to missing. Stated/measured counts still win.

Update [`packages/ai/src/prompts.ts`](packages/ai/src/prompts.ts): copy a spoken number word when cited; otherwise null, except a labeled visual count or a single stated each/lump-sum service. Pass cited evidence ids into classification from [`draft.ts`](packages/ai/src/draft.ts) and [`process-scope.ts`](apps/worker/src/process-scope.ts).

## 3. Compact mobile estimate lines

In [`priced-review.tsx`](apps/mobile/src/capture/priced-review.tsx) and [`ScopeSuggestionCard`](packages/ui-native/src/field-components.tsx):

- Stop rendering the Needs review pill. Keep `requiresReview` on the data for totals and checks.
- Replace the full-width Remove line button with a 48-point vertical ellipsis in the line corner. The menu offers Edit and Remove. Row tap still opens edit.
- Compact content: title, qty + unit, server amount. Drop the Quantity/Unit/Unit price stat bar.
- Keep Optional / Not included chips if they still fit without making the row tall.
- Remove still opens the existing confirm dialog.
- Both themes. Money stays server-supplied `MoneyText`. No cost or margin.
- Add a small kit menu/overflow control if none exists; 48-point targets on the ellipsis and menu actions.

## 4. One iPhone review surface

Keep iPhone EvidenceGrid add/remove/submit. Stop navigating to a separate Scope review page.

- In [`evidence-review.tsx`](apps/mobile/src/capture/evidence-review.tsx), remove `openResults`, the **Review scope and estimate** button, and the Scope review `Screen`. `onSubmitted` currently also opens that second screen; after submit, stay on Evidence.
- When the run is ready, render `ScopeApprovalList` on the same Evidence page. Put the draft estimate above the grid, matching Android [`review-screen.tsx`](apps/mobile/src/capture/review-screen.tsx), which already shows the estimate first when ready. A grid header slot keeps the 3-column list virtualized.
- Keep pipeline loader, add/remove evidence, and estimate edit/remove.
- Keep pipeline loader, add/remove evidence, and estimate edit/remove.
- [`PipelineLoaderHost`](apps/mobile/src/capture/pipeline-status.tsx) already sets `hideTopBar`. Confirm EvidenceGrid `TopBar` hides while the multi-step loader is showing.
- Update [`review-flow.test.ts`](apps/mobile/src/capture/review-flow.test.ts), which currently expects the separate Scope review screen.

## 5. Docs and tests

Update [`docs/AI-PIPELINE.md`](docs/AI-PIPELINE.md) and [`docs/ESTIMATING-ENGINE.md`](docs/ESTIMATING-ENGINE.md):

- spoken number words ground stated counts
- missing quantity is stored and shown as missing, not `0`, and is not priced as zero work
- visual counts are `ESTIMATED` and require review
- a stated each/lump-sum job may be quantity 1 when that is the honest unit
- room size still does not invent door/window/fixture counts

Tests to add or extend:

- AI grounding: [`packages/ai/src/pipeline.test.ts`](packages/ai/src/pipeline.test.ts) for `"two"`/`"2"`, pair/both/couple/dozen, lump-sum 1, photo-estimated count, invented digits still missing
- Room apply: [`packages/estimating/src/apply-quantities.test.ts`](packages/estimating/src/apply-quantities.test.ts) still leaves door/window counts null; estimated counts survive
- Draft build: [`packages/api/src/commercial.integration.test.ts`](packages/api/src/commercial.integration.test.ts) missing scope quantity becomes a null draft quantity, is not priced as 0, true 0 stays 0
- Display: mobile presenter/source tests and web qty rendering for null vs `"0"`
- Review flow: iPhone evidence + estimate on one page; compact line menu; no Needs review pill

## Verification

- Run the package tests above plus mobile review-flow/presenter tests.
- Exercise iPhone and Android review paths in the simulator or Expo: evidence, pipeline loader with hidden top bar, combined estimate, compact line menu, edit, remove confirm, missing quantity display.
- Do not claim a device recording test unless one was run.

## Out of scope

Proposals, Jobber, price-book redesign, and web visual restyle beyond missing-quantity display.
