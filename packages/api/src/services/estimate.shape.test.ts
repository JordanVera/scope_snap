import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { toEstimateView } from "./estimate";
import { toPriceBookItemView } from "./price-book";

describe("financial fields", () => {
  it("omits cost and margin when the caller cannot view financials", () => {
    const estimate = toEstimateView(
      {
        projectId: "project",
        currencyCode: "USD",
        customerName: "Customer",
        propertyAddress: "1 Test Street",
        companyName: "Company",
        companyPhone: null,
        companyEmail: null,
        companyWebsite: null,
        needsLocation: false,
        versions: [],
        version: {
          id: "version",
          number: 1,
          status: "DRAFT",
          createdAt: new Date("2026-12-28T00:00:00.000Z"),
          finishTier: "STANDARD",
          rateLocality: "Austin, TX",
          subtotal: { toString: () => "10" },
          tax: { toString: () => "0" },
          total: { toString: () => "10" },
          sections: [],
          adjustments: [],
          lines: [
            {
              id: "line",
              sectionId: "section",
              scopeItemId: null,
              priceBookItemId: "item",
              priceBookItemVersionId: "version-item",
              productName: "Labor",
              description: "Labor",
              quantity: { toString: () => "1" },
              unit: "hr",
              unitCost: { toString: () => "4" },
              unitPrice: { toString: () => "10" },
              pricingMethod: "UNIT",
              markupRate: { toString: () => "0.25" },
              marginRate: { toString: () => "0.2" },
              taxClass: "exempt",
              taxRate: { toString: () => "0" },
              minimumCharge: null,
              discountKind: null,
              discountValue: null,
              optional: false,
              selected: true,
              extendedCost: { toString: () => "4" },
              customerAmount: { toString: () => "10" },
              taxAmount: { toString: () => "0" },
              requiresReview: false,
              unapproved: false,
              rateSource: "PRICE_BOOK",
            },
          ],
        },
      },
      false,
    );
    const encoded = JSON.stringify(estimate);
    expect(encoded).not.toContain("unitCost");
    expect(encoded).not.toContain("markupRate");
    expect(encoded).not.toContain("marginRate");
    expect(encoded).not.toContain("extendedCost");
    expect(estimate.version?.lines[0]?.customerAmount).toBe("10.00");

    const item = toPriceBookItemView(
      {
        id: "item",
        name: "Labor",
        archivedAt: null,
        category: { name: "Sample" },
        currentVersion: {
          unitCost: { toString: () => "4" },
          unitPrice: { toString: () => "10" },
          unit: "hr",
          pricingMethod: "UNIT",
          lineType: "LABOR",
          markupRate: { toString: () => "0.25" },
          marginRate: null,
          taxClass: "exempt",
          minimumCharge: null,
          optional: false,
        },
      },
      false,
    );
    expect(item).not.toHaveProperty("unitCost");
    expect(item).not.toHaveProperty("markupRate");
    expect(item.unitPrice).toBe("10.00");
  });

  it("presents a missing quantity as null rather than zero", () => {
    const estimate = toEstimateView(
      {
        projectId: "project",
        currencyCode: "USD",
        customerName: "Customer",
        propertyAddress: "1 Test Street",
        companyName: "Company",
        companyPhone: null,
        companyEmail: null,
        companyWebsite: null,
        needsLocation: false,
        versions: [],
        version: {
          id: "version",
          number: 1,
          status: "DRAFT",
          createdAt: new Date("2026-12-28T00:00:00.000Z"),
          finishTier: "STANDARD",
          rateLocality: null,
          subtotal: { toString: () => "0" },
          tax: { toString: () => "0" },
          total: { toString: () => "0" },
          sections: [],
          adjustments: [],
          lines: [
            {
              id: "line",
              sectionId: "section",
              scopeItemId: null,
              priceBookItemId: null,
              priceBookItemVersionId: null,
              productName: "Paint door trim",
              description: "Paint door trim",
              quantity: null,
              unit: "ea",
              unitCost: null,
              unitPrice: { toString: () => "10" },
              pricingMethod: "UNIT",
              markupRate: null,
              marginRate: null,
              taxClass: "standard",
              taxRate: { toString: () => "0" },
              minimumCharge: null,
              discountKind: null,
              discountValue: null,
              optional: false,
              selected: true,
              extendedCost: null,
              customerAmount: null,
              taxAmount: null,
              requiresReview: true,
              unapproved: false,
              rateSource: "UNPRICED",
            },
          ],
        },
      },
      false,
    );
    expect(estimate.version?.lines[0]?.quantity).toBeNull();
    expect(estimate.version?.lines[0]?.customerAmount).toBeNull();
  });

  it("shows a missing web quantity as a dash", () => {
    const editor = readFileSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../../../apps/web/src/components/workspace/estimate-editor.tsx",
      ),
      "utf8",
    );
    expect(editor).toMatch(/line\.quantity \?\? "—"/);
    expect(editor).toMatch(/Quantity missing/);
  });
});
