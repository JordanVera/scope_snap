import type { EstimateView, ScopeReview } from "@scopesnap/validators";

type ReviewPermission = Pick<ScopeReview, "canEdit">;

export function canReadReviewEstimate(scope: ReviewPermission | null): boolean {
  return scope?.canEdit === true;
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
    versionId: version.id,
    currencyCode,
    draft: version.status === "DRAFT",
    title: version.status === "DRAFT" ? "Draft estimate" : "Saved estimate version",
    number: version.number,
    createdAt: version.createdAt,
    finishTier: version.finishTier,
    rateLocality: version.rateLocality,
    customerName: estimate.customerName,
    propertyAddress: estimate.propertyAddress,
    companyName: estimate.companyName,
    companyPhone: estimate.companyPhone,
    companyEmail: estimate.companyEmail,
    companyWebsite: estimate.companyWebsite,
    needsLocation: estimate.needsLocation,
    subtotal: version.subtotal,
    tax: version.tax,
    total: version.total,
    sections: version.sections.map((section) => ({
      id: section.id,
      name: section.name,
      areaId: section.areaId,
      dimensionNote: section.dimensionNote,
      dimensionsEstimated: section.dimensionsEstimated,
      length: section.length,
      width: section.width,
      height: section.height,
      unit: section.unit,
    })),
    lines: version.lines.map((line) => ({
      id: line.id,
      sectionId: line.sectionId,
      productName: line.productName,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: line.unitPrice,
      customerAmount: line.customerAmount,
      requiresReview: line.requiresReview,
      unapproved: line.unapproved,
      rateSource: line.rateSource,
      optional: line.optional,
      selected: line.selected,
      priceBookItemId: line.priceBookItemId,
    })),
  } as const;
}
