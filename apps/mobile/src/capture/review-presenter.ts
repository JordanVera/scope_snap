import type { EstimateView, ScopeReview } from "@scopesnap/validators";

type ReviewPermission = Pick<ScopeReview, "canEdit">;
type ReviewState = ScopeReview["sections"][number]["items"][number]["reviewState"];

export function canReadReviewEstimate(scope: ReviewPermission | null): boolean {
  return scope?.canEdit === true;
}

export function canApproveReviewItem(
  scope: ReviewPermission | null,
  state: ReviewState,
): boolean {
  return canReadReviewEstimate(scope) && state === "SUGGESTED";
}

/**
 * forProject may include financial internals for elevated roles. Keep the
 * allowlist at the response boundary so no such fields reach rendering.
 */
export function presentReviewEstimate(
  scope: ReviewPermission | null,
  projectId: string,
  estimate: EstimateView,
) {
  if (
    !canReadReviewEstimate(scope) ||
    !estimate.canEdit ||
    estimate.projectId !== projectId
  ) {
    return { kind: "unavailable" } as const;
  }
  const { currencyCode, version } = estimate;
  if (!version) {
    return { kind: "empty" } as const;
  }
  return {
    kind: "ready",
    currencyCode,
    draft: version.status === "DRAFT",
    title: version.status === "DRAFT" ? "Priced draft" : "Saved estimate version",
    number: version.number,
    subtotal: version.subtotal,
    tax: version.tax,
    total: version.total,
    sections: version.sections.map((section) => ({ id: section.id, name: section.name })),
    lines: version.lines.map((line) => ({
      id: line.id,
      sectionId: line.sectionId,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      customerAmount: line.customerAmount,
      requiresReview: line.requiresReview,
      unapproved: line.unapproved,
      optional: line.optional,
      selected: line.selected,
    })),
  } as const;
}
