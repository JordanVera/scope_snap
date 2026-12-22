import { roleHasPermission } from "@scopesnap/auth";
import type { EstimateView } from "@scopesnap/validators";
import { describe, expect, it } from "vitest";
import {
  canApproveReviewItem,
  canReadReviewEstimate,
  presentReviewEstimate,
} from "./review-presenter";

const draft = {
  projectId: "project-a",
  canEdit: true,
  canViewFinancials: true,
  currencyCode: "CAD",
  versions: [],
  version: {
    id: "version-a",
    number: 7,
    status: "DRAFT",
    subtotal: "9007199254740993.10",
    tax: "0.09",
    total: "9007199254740993.19",
    sections: [],
    adjustments: [],
    lines: [
      {
        id: "line-a",
        sectionId: "section-a",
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
    expect(canApproveReviewItem(technician, "SUGGESTED")).toBe(false);
    expect(canReadReviewEstimate(technician)).toBe(false);
    expect(canReadReviewEstimate(null)).toBe(false);
    expect(presentReviewEstimate(technician, "project-a", draft)).toEqual({
      kind: "unavailable",
    });
  });

  it("lets an authorized reviewer approve only suggested items", () => {
    const estimator = { canEdit: roleHasPermission("ESTIMATOR", "estimate:edit") };
    expect(canReadReviewEstimate(estimator)).toBe(true);
    expect(canApproveReviewItem(estimator, "SUGGESTED")).toBe(true);
    for (const state of ["APPROVED", "REJECTED", "EDITED"] as const) {
      expect(canApproveReviewItem(estimator, state)).toBe(false);
    }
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
      currencyCode: "CAD",
      draft: true,
      title: "Priced draft",
      number: 7,
      subtotal: "9007199254740993.10",
      tax: "0.09",
      total: "9007199254740993.19",
      sections: [],
      lines: [
        {
          id: "line-a",
          sectionId: "section-a",
          description: "Install trim",
          quantity: "1.250",
          unit: "ft",
          customerAmount: "9007199254740993.10",
          optional: false,
          selected: true,
          requiresReview: false,
          unapproved: false,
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
});
