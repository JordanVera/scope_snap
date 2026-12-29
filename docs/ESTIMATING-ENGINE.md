# Estimating engine

**Status:** Implemented in `packages/estimating`. The engine tests pass, including markup, target margin, a rejected margin of 1 or more, fractional quantities, mixed tax, a zero cost, allowances, discounts, optional lines, and a total equal to the sum of the included lines. The web and the phone display the decimal strings the server stored. They do not recompute them. Mobile cannot import this package.

The package is pure TypeScript and `decimal.js`. It does not import Prisma, React, or an AI SDK. The model may propose a quantity and a price-book item id. The engine computes money.

`deriveRoomQuantities` converts length, width, and height to feet, then computes floor area (`length × width`), ceiling area, floor perimeter (`2 × (length + width)`), and gross wall area (`perimeter × height`). Doors and windows are not deducted. A missing scope quantity for those surfaces is filled from that result. A stated or measured line quantity stays. Estimated room sizes still produce quantities, marked for review, and those quantities enter the draft total. Count and lump-sum lines are not derived from room size. A labeled estimated count from photos stays on the line and requires review.

A missing quantity stays null on the draft line. It is not stored as `0`, displayed as `0`, or priced as zero work. A true zero stays zero. Unpriced and missing-quantity lines keep null amounts.

## Line types

Labor, materials, equipment, subcontractor, combined labor and materials, allowance, fixed-price service, discount, optional, contingency, custom.

## Pricing methods

Fixed, unit, labor-only, material-only, combined, allowance, cost-plus, markup, and target margin. Markup is profit divided by cost. Gross margin is profit divided by selling price.

- 25% markup on a 1000 cost sells at 1250 and is a 20% margin.
- 25% target margin on a 1000 cost sells at 1000 / 0.75 before currency rounding.

A margin greater than or equal to 1 is rejected.

## Order of operations

Intermediate scale is 8. Rounding is half away from zero (`ROUND_HALF_UP`).

1. Extended cost = quantity × unit cost.
2. Selling price from the selected method.
3. Line discount, percent or fixed.
4. Minimum charge, if the line has one.
5. Round the customer line amount to the currency minor unit. `currencyScale` reads the currency. USD is 2. JPY is 0. An unknown code is rejected.
6. Tax the configured base. Tax class and organization settings decide taxability. The model does not. Default is per-line tax so displayed tax sums match the total. An organization may later choose tax on the estimate total.
7. Estimate-level adjustments after line totals, then one rounding.
8. Unselected optional items are excluded from the total. Generated draft lines are included.

Customer snapshots copy the rounded lines, the price-book item id, and the item version id. A later price-book edit inserts a version and does not update estimate rows. Refresh prices recopies current versions onto the open draft. If the person is looking at a saved version, refresh changes the draft and leaves the saved rows in place. Internal cost, markup, margin, and extended cost are omitted from the API payload unless the caller has `estimate:view_financials`. They are not hidden with CSS.

A line with no price book version stores null amounts and `requiresReview`. That is not a zero price. A zero cost is stored only when the price-book version says zero.

CSV import previews, then commits in a transaction. The natural key is category plus name. An unchanged price does nothing. Scientific notation is rejected. `standard` and `exempt` are known tax classes. Any other class must already exist on `EstimateTaxRule`. The seed does not insert prices.

## Match order

1. Price the contractor selected
2. Exact company price-book item
3. Approved synonym
4. Previously approved company price, when that history exists
5. AI suggestion, marked unverified
6. Regional unit rate for the job or service-area address, when the book misses
7. Unpriced, requiring review

## Tests required before the engine is called done

Markup example, margin example, fractional quantities, mixed tax classes, zero-cost lines, allowances, discounts, optional items, and a total that equals the sum of the displayed lines.
