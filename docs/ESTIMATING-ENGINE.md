# Estimating engine

**Status:** Specified. Not implemented. `packages/estimating` will be created in Phase 6 with these rules and tests. No price is calculated anywhere else, and no price is hardcoded in application logic.

The package is pure TypeScript and `decimal.js`. It does not import Prisma, React, or an AI SDK. The model may propose a quantity and a price-book item id. The engine computes money.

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
5. Round the customer line amount to the currency minor unit. The scale comes from the currency, not from a hardcoded `2`, even though the MVP is one currency per organization and USD uses 2.
6. Tax the configured base. Tax class and organization settings decide taxability. The model does not. Default is per-line tax so displayed tax sums match the total. An organization may later choose tax on the estimate total.
7. Estimate-level adjustments after line totals, then one rounding.
8. Unselected optional items are excluded from the contract total and listed separately.

Customer snapshots copy the rounded lines. A later price-book edit does not change them. Internal cost and margin are removed by the proposal presenter, not by hiding them with CSS.

## Match order

1. Price the contractor selected
2. Exact company price-book item
3. Approved synonym
4. Previously approved company price, when that history exists
5. AI suggestion, marked unverified
6. Unpriced, requiring review

## Tests required before the engine is called done

Markup example, margin example, fractional quantities, mixed tax classes, zero-cost lines, allowances, discounts, optional items, and a total that equals the sum of the displayed lines.
