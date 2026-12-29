import { roleHasPermission } from "@scopesnap/auth";
import type { EstimateView } from "@scopesnap/validators";
import { describe, expect, it } from "vitest";
import { canReadReviewEstimate, presentReviewEstimate } from "./review-presenter";

const draft = {
  projectId: "project-a",
  canEdit: true,
  canViewFinancials: true,
  currencyCode: "CAD",
  customerName: "Customer",
  propertyAddress: "1 Test Street",
  companyName: "Company",
  companyPhone: null,
  companyEmail: null,
  companyWebsite: null,
  needsLocation: false,
  versions: [],
  version: {
    id: "version-a",
    number: 7,
    status: "DRAFT",
    createdAt: "2026-12-28T00:00:00.000Z",
    finishTier: "standard",
    rateLocality: "Austin, TX",
    subtotal: "9007199254740993.10",
    tax: "0.09",
    total: "9007199254740993.19",
    sections: [],
    adjustments: [],
    lines: [
      {
        id: "line-a",
        sectionId: "section-a",
        productName: "Install trim",
        description: "Install trim",
        quantity: "1.250",
        unit: "ft",
        unitPrice: "5.16",
        customerAmount: "9007199254740993.10",
        taxAmount: "0.09",
        taxClass: "standard",
        optional: false,
        selected: true,
        requiresReview: false,
        unapproved: false,
        rateSource: "price_book",
        priceBookItemId: null,
        unitCost: "12.34",
        extendedCost: "15.43",
        markupRate: "0.21",
        marginRate: "0.46",
      },
    ],
  },
} satisfies EstimateView;

describe("mobile review permissions", () => {
  it("fails closed before scope loads and for field technicians", () => {
    const technician = {
      canEdit: roleHasPermission("FIELD_TECHNICIAN", "estimate:edit"),
    };
    expect(canReadReviewEstimate(technician)).toBe(false);
    expect(canReadReviewEstimate(null)).toBe(false);
    expect(presentReviewEstimate(technician, "project-a", draft)).toEqual({
      kind: "unavailable",
    });
  });

  it("lets an authorized reviewer open the draft estimate", () => {
    const estimator = { canEdit: roleHasPermission("ESTIMATOR", "estimate:edit") };
    expect(canReadReviewEstimate(estimator)).toBe(true);
    expect(
      presentReviewEstimate(estimator, "project-a", { ...draft, canEdit: false }),
    ).toEqual({ kind: "unavailable" });
    expect(presentReviewEstimate(estimator, "project-b", draft)).toEqual({
      kind: "unavailable",
    });
  });
});

describe("customer pricing projection", () => {
  const editor = { canEdit: true };

  it("copies server strings and currency without including financial internals", () => {
    expect(presentReviewEstimate(editor, "project-a", draft)).toEqual({
      kind: "ready",
      versionId: "version-a",
      currencyCode: "CAD",
      draft: true,
      title: "Draft estimate",
      number: 7,
      createdAt: "2026-12-28T00:00:00.000Z",
      finishTier: "standard",
      rateLocality: "Austin, TX",
      customerName: "Customer",
      propertyAddress: "1 Test Street",
      companyName: "Company",
      companyPhone: null,
      companyEmail: null,
      companyWebsite: null,
      needsLocation: false,
      subtotal: "9007199254740993.10",
      tax: "0.09",
      total: "9007199254740993.19",
      sections: [],
      lines: [
        {
          id: "line-a",
          sectionId: "section-a",
          productName: "Install trim",
          description: "Install trim",
          quantity: "1.250",
          unit: "ft",
          unitPrice: "5.16",
          customerAmount: "9007199254740993.10",
          optional: false,
          selected: true,
          requiresReview: false,
          unapproved: false,
          rateSource: "price_book",
          priceBookItemId: null,
        },
      ],
    });
  });

  it("distinguishes a saved version, a zero price, a missing price, and no version", () => {
    const line = draft.version.lines[0]!;
    const saved = presentReviewEstimate(editor, "project-a", {
      ...draft,
      version: {
        ...draft.version,
        status: "SAVED",
        lines: [
          { ...line, customerAmount: "0.00" },
          { ...line, id: "line-b", customerAmount: null },
        ],
      },
    });
    expect(saved).toMatchObject({
      kind: "ready",
      title: "Saved estimate version",
      lines: [{ customerAmount: "0.00" }, { customerAmount: null }],
    });
    expect(
      presentReviewEstimate(editor, "project-a", { ...draft, version: null }),
    ).toEqual({ kind: "empty" });
  });

  it("keeps a missing quantity distinct from a true zero", () => {
    const line = draft.version.lines[0]!;
    const presented = presentReviewEstimate(editor, "project-a", {
      ...draft,
      version: {
        ...draft.version,
        lines: [
          { ...line, quantity: null, customerAmount: null },
          { ...line, id: "line-zero", quantity: "0", customerAmount: "0.00" },
        ],
      },
    });
    expect(presented).toMatchObject({
      kind: "ready",
      lines: [
        { quantity: null, customerAmount: null },
        { quantity: "0", customerAmount: "0.00" },
      ],
    });
  });
});
