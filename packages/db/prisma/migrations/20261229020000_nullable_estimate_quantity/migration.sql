-- Missing estimate quantities stay distinct from a true zero.
ALTER TABLE "EstimateLineItem" ALTER COLUMN "quantity" DROP NOT NULL;

-- Repair open drafts that stored 0 for a missing scope quantity. Saved versions stay unchanged.
UPDATE "EstimateLineItem" AS line
SET
  "quantity" = NULL,
  "extendedCost" = NULL,
  "customerAmount" = NULL,
  "taxAmount" = NULL,
  "requiresReview" = TRUE
FROM "EstimateVersion" AS version, "ScopeItem" AS item
WHERE line."versionId" = version.id
  AND version.status = 'DRAFT'
  AND line."scopeItemId" = item.id
  AND item.quantity IS NULL;
