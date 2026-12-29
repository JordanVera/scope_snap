---
name: Room dimension quantities
overview: When a walkthrough states room length, width, and height, code derives floor area, floor perimeter, wall area, and ceiling area and applies those quantities to matching draft lines. When no size is stated, a vision stage estimates the room dimensions; those quantities enter the draft total, labeled as estimates and marked for review.
todos:
  - id: room-geometry
    content: Add RoomDimension storage, ESTIMATED quantity origin, and decimal deriveRoomQuantities for floor, ceiling, perimeter, and walls
    status: completed
  - id: dimensions-stage
    content: "Add the dimensions AI stage: ground stated L×W×H, estimate missing axes from images, persist per room"
    status: completed
  - id: apply-quantities
    content: Tag scope surfaces and apply derived or estimated room quantities to missing SF/LF lines before the draft is priced
    status: completed
  - id: review-ui
    content: Show room dimension notes on mobile and web estimates and allow estimator correction on the open draft
    status: completed
  - id: tests-docs
    content: Update rules and docs, add geometry/grounding/application/tenant tests, run lint/typecheck/tests, and verify estimate flows
    status: completed
isProject: false
---

# Room dimensions and derived quantities

## What changes

Today the model may copy a quantity only when that exact number appears in a cited transcript span or typed measurement. It must not multiply. Rooms have no stored size. Floor, base, wall, and ceiling lines therefore stay at quantity `0` unless someone spoke a finished square-foot or linear-foot number.

After this work, each accepted room can carry length, width, and height. Code, not the model, turns those three numbers into:

- Floor area: `length × width` (SF)
- Ceiling area: `length × width` (SF)
- Floor perimeter: `2 × (length + width)` (LF), used for base and similar runs
- Gross wall area: `perimeter × height` (SF)

Stated sizes win. If the visit never states a size in speech, notes, typed measurements, or readable photo text, the model estimates the missing dimensions from photos and frames. Estimated quantities go into the draft total, stay labeled as estimates, and stay marked for review. Saving a version is still the human confirmation.

```mermaid
flowchart LR
  rooms[Rooms accepted] --> dims[Dimensions stage]
  dims --> stated[Stated L W H grounded in code]
  dims --> estimated[Missing axes estimated from images]
  stated --> geom[Decimal room geometry]
  estimated --> geom
  geom --> scope[Scope tags each line surface]
  scope --> apply[Code applies floor perimeter walls ceiling]
  apply --> draft[Draft estimate total]
```

## Decisions

- The model still does not multiply, compute tax, or set money. [`packages/estimating`](packages/estimating) owns every derived quantity, using `decimal.js`.
- Rectangular rooms only. Wall area is gross: doors and windows are not deducted. Units convert to feet before the formulas run (`in` and `m` included).
- A quantity the speaker or a typed measurement already gave for that line stays. Derived room quantities fill lines whose quantity is still missing.
- Count items such as doors, windows, and fixtures stay counts. Room size does not invent a count.
- If length and width are stated and height is not, keep the stated floor size and estimate height only. Wall quantities that depend on that height are estimates and require review.
- Estimated dimensions and the quantities derived from them are included in the draft total, labeled as estimates, and `requiresReview`.
- LiDAR, AR, and 3D reconstruction stay out of scope. This is a rough vision estimate, not a measured survey.
- Contractor edits to a line quantity still survive rebuild. Editing a room’s dimensions recomputes only lines that still use the derived or estimated quantity.

## 1. Store room size and compute geometry

Add a tenant-owned `RoomDimension` row per walkthrough and area in [`packages/db/prisma/schema.prisma`](packages/db/prisma/schema.prisma): length, width, height as `Decimal(14,4)`, unit, per-axis origin (`STATED`, `MEASURED`, `ESTIMATED`), `requiresReview`, generation, and citation ids. Child keys use `(id, organizationId)`. Forward-only migration.

Add `ESTIMATED` to `QuantityOrigin`. Keep `DERIVED` for quantities computed from stated or measured dimensions.

In [`packages/estimating`](packages/estimating), add `deriveRoomQuantities` next to [`deriveArea`](packages/estimating/src/engine.ts). Cover `12 × 14 × 8` → floor `168`, ceiling `168`, perimeter `52`, walls `416`, plus unit conversion and rejection of non-decimal input.

## 2. Dimensions stage

Add a `dimensions` stage after rooms and before observe/scope in [`packages/ai/src/catalog.ts`](packages/ai/src/catalog.ts), the Prisma `AiStage` enum, worker/API stage maps, and [`apps/worker/src/process-scope.ts`](apps/worker/src/process-scope.ts). It waits for visual media and receives the same capped JPEGs as rooms and observations.

The model returns, per accepted `areaId`:

- length, width, height as decimal strings or null
- unit
- whether each axis was stated or estimated
- citations

Code then grounds the result:

- A stated axis is kept only when the cited transcript, note, typed measurement, or photo evidence contains that number. Reuse the grounding idea in [`packages/ai/src/quantity.ts`](packages/ai/src/quantity.ts).
- An estimated axis is allowed only when that axis was not stated. Estimated axes set `requiresReview`.
- Unknown area or evidence ids are dropped. A room with no usable dimensions stays without a `RoomDimension` row.
- The model does not return floor, wall, ceiling, or perimeter totals.

Mock runs write labeled sample dimensions and never present them as measured.

Put the accepted dimensions on the evidence packet so later stages can see them. Update observe/scope prompts: record stated sizes; do not compute areas; scope items declare a `surface` of `floor`, `walls`, `ceiling`, `perimeter`, `count`, or `explicit`.

## 3. Apply quantities after scope

After scope is saved, a deterministic pass fills missing quantities:

- `floor` + SF → floor area, unit `SF` or `sq ft`
- `ceiling` + SF → ceiling area
- `walls` + SF → gross wall area
- `perimeter` + LF → floor perimeter
- `explicit` or `count` → leave the classified quantity alone
- If `surface` is missing, use a conservative title/unit fallback (`base`, `baseboard`, `floor`, `ceiling`, `wall`, `paint`) and otherwise leave the quantity missing

Origin is `DERIVED` when every axis used in that formula was stated or measured. Origin is `ESTIMATED` when any needed axis was estimated. Estimated and derived-from-estimate lines set `requiresReview`. [`buildEstimateDraft`](packages/api/src/services/estimate.ts) copies those quantities onto lines and includes estimated quantities in the total, while still setting `requiresReview` for `ESTIMATED` and `MISSING`.

Rates still propose unit rates only. Checks still flag lines that remain without a quantity. Add a check when a room’s dimensions are estimated.

## 4. Show and correct room size

Extend [`estimateViewSchema`](packages/validators/src/estimate.ts) so each room section can carry the dimension note: `12 × 14 × 8 ft`, floor/wall/ceiling/perimeter, and whether the size is stated or estimated.

On mobile [`priced-review.tsx`](apps/mobile/src/capture/priced-review.tsx) and web [`estimate-editor.tsx`](apps/web/src/components/workspace/estimate-editor.tsx), show that note on the room section. An estimator can correct length, width, and height on the open draft. The server stores the correction as stated, recomputes room quantities, and rebuilds derived or estimated lines that the contractor has not already edited. Other tenants cannot read or edit those dimensions.

## 5. Rules, docs, and tests

Update [`.cursor/rules/ai.mdc`](.cursor/rules/ai.mdc), [`.cursor/rules/architecture.mdc`](.cursor/rules/architecture.mdc), [`docs/AI-PIPELINE.md`](docs/AI-PIPELINE.md), [`docs/ESTIMATING-ENGINE.md`](docs/ESTIMATING-ENGINE.md), [`docs/DATABASE.md`](docs/DATABASE.md), and [`docs/PRODUCT.md`](docs/PRODUCT.md):

- Code derives room quantities. The model does not multiply.
- Stated sizes need a cited source.
- Missing sizes may be estimated from images. Those quantities are labeled estimates, included in the draft total, and require review.

Tests:

- Geometry: `12 × 14 × 8`, unit conversion, decimal rejection.
- Grounding: a stated `12` is kept only when the citation contains it; an invented stated size is dropped; a missing axis may be estimated.
- Application: flooring takes floor SF, base takes perimeter LF, wall paint takes wall SF, a spoken `400 square feet` is not overwritten, a door count stays a count.
- Draft: estimated quantities are in the total and `requiresReview`; a contractor quantity edit survives a dimension correction; another tenant cannot update dimensions.
- Mock dimensions stay labeled sample data.

Run lint, typecheck, and tests. Verify the mobile and web estimate room notes and dimension correction. Report any live-model or device check that was not run.
