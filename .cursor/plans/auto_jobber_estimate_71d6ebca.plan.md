---
name: Auto Jobber Estimate
overview: Generate a Jobber-style itemized draft estimate automatically from the video, price unmatched lines from the job or service-area address, and let the contractor edit, remove, and reprice lines on mobile and web without approving each item.
todos:
  - id: auto-include-lines
    content: Include generated scope lines in the draft total and remove per-item approval as the estimate gate on mobile and web
    status: completed
  - id: regional-rates
    content: Add AI rates stage, service-area settings, price-book-first fallback, and standard/high-end tier stored on the draft
    status: completed
  - id: edit-remove-reprice
    content: Add removeLine, unit-price override, preserved contractor edits, and editable estimate UI on mobile and web
    status: completed
  - id: jobber-layout
    content: "Render the contractor estimate in Jobber quote layout: header, room sections, product/description/qty/unit price/total"
    status: completed
  - id: tests-docs
    content: Update rules and docs, add pricing/edit/tenant tests, run lint/typecheck/tests, and verify mobile and web estimate flows
    status: completed
isProject: false
---

# Automatic Jobber-style estimate from video

## What changes

Today the pipeline already drafts an estimate after the video, but suggested lines stay out of the total until each item is approved in [`apps/mobile/src/capture/scope-approval.tsx`](apps/mobile/src/capture/scope-approval.tsx). Mobile pricing is read-only. Prices come only from the company price book. There is no address-based rate, no line delete, and no direct unit-price edit.

After this work, a finished video produces a Jobber-style draft estimate with included line items and a real total. The contractor edits, removes, or reprices lines. Saving a version remains the human confirmation. Published/saved versions stay immutable.

```mermaid
flowchart LR
  video[Video submitted] --> pipeline[AI scope per room]
  pipeline --> match[Match company price book]
  match -->|hit| bookPrice[Snapshot book price]
  match -->|miss| regional[AI regional unit rate]
  regional --> engine[Decimal engine qty times unit]
  bookPrice --> engine
  engine --> draft[Jobber-style draft estimate]
  draft --> edit[Edit remove reprice]
```

## Decisions

- Company price book wins on a verified match. AI regional rates apply only when the match is unpriced.
- AI picks standard or high-end from the video and narration. The contractor can switch the whole draft afterward. Switching reprices regional-rate lines only.
- Location is the project property address when it is real. Placeholder `"Address to be added"` falls back to the company service area. If neither exists, unmatched lines stay unpriced and the UI asks for an address or service area.
- The model may propose a unit rate as a decimal string. [`packages/estimating`](packages/estimating) still computes every line total, tax, and estimate total. The model never multiplies money.
- Suggested scope is included in the draft total. The estimate stays labeled as an AI draft until a version is saved. Mock runs stay labeled and are not treated as a finished estimate.
- Quantities still need a cited source or stay missing and flagged. The model still does not invent measurements.
- Jobber quote/PDF export and payment-schedule/warranty pages stay Phase 7/8. This work matches the uploaded quote’s contractor-facing line-item layout.

## 1. Auto-include generated lines

In [`packages/api/src/services/estimate.ts`](packages/api/src/services/estimate.ts), stop writing `unapproved: true` for suggested scope on new drafts. Include those lines in `priceEstimate` totals. Keep `requiresReview` for missing quantities, affected citations, and unverified rates.

Update the engine contract in [`packages/estimating/src/engine.ts`](packages/estimating/src/engine.ts) and [`docs/ESTIMATING-ENGINE.md`](docs/ESTIMATING-ENGINE.md): unselected optional lines stay out of the total; generated draft lines are in the total.

On mobile, make the priced estimate the primary result after processing. Remove the per-item Approve gate from [`scope-approval.tsx`](apps/mobile/src/capture/scope-approval.tsx) and [`review-presenter.ts`](apps/mobile/src/capture/review-presenter.ts). Keep evidence and a collapsed scope list for reference. Do the same on web scope review.

Update the architecture and AI rules that currently require per-item approval before work is confirmed: [`.cursor/rules/architecture.mdc`](.cursor/rules/architecture.mdc), [`.cursor/rules/ai.mdc`](.cursor/rules/ai.mdc), [`.cursor/rules/estimating.mdc`](.cursor/rules/estimating.mdc), [`docs/PRODUCT.md`](docs/PRODUCT.md), [`docs/AI-PIPELINE.md`](docs/AI-PIPELINE.md).

## 2. Regional rates when the book misses

Add a `rates` stage after scope in [`packages/ai`](packages/ai) and [`apps/worker/src/process-scope.ts`](apps/worker/src/process-scope.ts):

- Input: unmatched scope items, units, finish cues from observations/frames, and a location label (city/region/postal). Do not log the address.
- Output, Zod-validated: `finishTier` (`standard` | `high_end`), locality used, and per item a unit, unit rate decimal string, and short basis (`SF`, `LF`, or each). Reject non-decimal rates. Ignore any line total the model emits.
- Mock path: labeled sample rates, never presented as live market pricing.

Persist on the draft:

- `EstimateVersion.finishTier`, `rateLocality`
- `EstimateLineItem.rateSource`: `price_book` | `regional` | `manual`
- Regional `unitPrice` snapshot with `pricingMethod` unit

Extend match order in [`docs/ESTIMATING-ENGINE.md`](docs/ESTIMATING-ENGINE.md): after unpriced, apply the regional rate if present.

Add company service area to [`OrganizationSettings`](packages/db/prisma/schema.prisma) and workspace settings on web and mobile: city, region, postal code. Use it when the property address is still the draft placeholder.

`estimates.setFinishTier` on a draft switches standard/high-end and rebuilds regional rates through the same pricing path.

## 3. Edit, remove, and reprice lines

API, draft only, `estimate:edit`, tenant-scoped:

- Extend [`estimateLineUpdateSchema`](packages/validators/src/estimate.ts) with optional `unitPrice`. A typed price sets `rateSource` to `manual`, clears the book version if needed, and lets the engine recompute the line.
- Add `estimates.removeLine`. If the line is scope-linked, mark that scope item `REJECTED` so rebuild does not restore it.
- Preserve contractor edits on rebuild: description, quantity, unit, manual price, and removals. Do not let `buildEstimateDraft` overwrite a line the estimator already changed.

Mobile: replace read-only [`priced-review.tsx`](apps/mobile/src/capture/priced-review.tsx) with a Jobber-style editable list. Tap a line to change product/service, description, qty, unit, and unit price. Swipe or a Remove action deletes it. Show server-returned unit price and line total. Add line stays available.

Web: update [`estimate-editor.tsx`](apps/web/src/components/workspace/estimate-editor.tsx) with the same fields, a visible unit-price input, and Remove. Keep save version and refresh prices.

## 4. Jobber-style estimate layout

Shape the contractor estimate on mobile and web like the uploaded Elite Restorations quote:

- Header: customer, job address, estimate number, date, total
- Company name and contact from branding
- Room sections named like `KITCHEN`, with a short measured-area note when a quantity exists
- Columns: Product/Service, Description, Qty, Unit Price, Total
- Product/Service from the price-book name or the scope title; Description from scope detail
- Footer: subtotal, tax, total

Extend [`estimateViewSchema`](packages/validators/src/estimate.ts) and `getEstimate` with the customer, property, branding, finish tier, and line product name needed to render that header and table. Do not put cost or margin on mobile or customer surfaces.

Payment schedule, warranty, signature, PDF, and Jobber push stay later phases.

## 5. Tests and docs

- Integration: generated draft total includes suggested lines; book match beats regional rate; unmatched line takes the regional rate; remove stays removed after rebuild; manual unit price survives rebuild; finish-tier switch reprices only regional lines; other tenants cannot edit or delete lines.
- Engine/unit: decimal unit-rate application, rounding, optional lines still excluded.
- AI: rates schema rejects non-decimals; mock is labeled; quantities still require a source.
- Update [`docs/AI-PIPELINE.md`](docs/AI-PIPELINE.md), [`docs/ESTIMATING-ENGINE.md`](docs/ESTIMATING-ENGINE.md), [`docs/DATABASE.md`](docs/DATABASE.md), [`docs/ROADMAP.md`](docs/ROADMAP.md).
- Run lint, typecheck, and tests. Verify the mobile estimate edit/remove flow and the web editor in the browser. Report any live-model, device, or PDF checks that were not run.
