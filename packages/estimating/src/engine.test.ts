import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { convertLength, convertRoomSize, currencyScale, deriveArea, deriveRoomQuantities, preferredLengthUnit, priceEstimate, priceLine, type PricedLineInput } from "./index";
import { matchPriceBook } from "./match";
import { parsePriceBookCsv } from "./csv";

function line(overrides: Partial<PricedLineInput> & Pick<PricedLineInput, "method">): PricedLineInput {
  return {
    id: "line",
    quantity: "1",
    unitCost: "1000",
    unitPrice: null,
    markupRate: null,
    marginRate: null,
    discountKind: null,
    discountValue: null,
    minimumCharge: null,
    taxRate: "0",
    optional: false,
    selected: true,
    ...overrides,
  };
}

describe("estimating engine", () => {
  it("sells a 25 percent markup on a 1000 cost at 1250", () => {
    const priced = priceLine(line({ method: "markup", markupRate: "0.25" }), 2);
    expect(priced.customerAmount).toBe("1250.00");
  });

  it("sells a 25 percent target margin on a 1000 cost at 1000 divided by 0.75", () => {
    const priced = priceLine(line({ method: "target_margin", marginRate: "0.25" }), 2);
    expect(priced.customerAmount).toBe("1333.33");
  });

  it("rejects a margin of 1 or more", () => {
    expect(() => priceLine(line({ method: "target_margin", marginRate: "1" }), 2)).toThrow(/margin/i);
  });

  it("prices a fractional quantity", () => {
    const priced = priceLine(
      line({ method: "unit", quantity: "2.5", unitCost: "10", unitPrice: "12" }),
      2,
    );
    expect(priced.customerAmount).toBe("30.00");
    expect(priced.extendedCost).toBe("25.00000000");
  });

  it("taxes mixed classes per line so the taxes add up", () => {
    const priced = priceEstimate({
      currencyScale: 2,
      adjustments: [],
      lines: [
        line({ id: "a", method: "fixed", unitPrice: "100", unitCost: "40", taxRate: "0.10" }),
        line({ id: "b", method: "fixed", unitPrice: "50", unitCost: "0", taxRate: "0" }),
      ],
    });
    expect(priced.lines.map((item) => item.taxAmount)).toEqual(["10.00", "0.00"]);
    expect(priced.tax).toBe("10.00");
    expect(priced.total).toBe("160.00");
  });

  it("allows a zero-cost line", () => {
    const priced = priceLine(line({ method: "allowance", unitCost: "0", unitPrice: "250" }), 2);
    expect(priced.extendedCost).toBe("0.00000000");
    expect(priced.customerAmount).toBe("250.00");
  });

  it("applies a line discount and a minimum charge", () => {
    const discounted = priceLine(
      line({ method: "fixed", unitPrice: "100", unitCost: "40", discountKind: "percent", discountValue: "0.10" }),
      2,
    );
    expect(discounted.customerAmount).toBe("90.00");
    const minimum = priceLine(
      line({ method: "fixed", unitPrice: "20", unitCost: "5", minimumCharge: "75" }),
      2,
    );
    expect(minimum.customerAmount).toBe("75.00");
  });

  it("includes a generated draft line in the total", () => {
    const priced = priceEstimate({
      currencyScale: 2,
      adjustments: [],
      lines: [
        line({ id: "approved", method: "fixed", unitPrice: "100", unitCost: "40" }),
        line({
          id: "suggested",
          method: "unit",
          unitPrice: "80",
          unitCost: "0",
          unapproved: true,
        }),
      ],
    });
    expect(priced.lines[1]?.included).toBe(true);
    expect(priced.lines[1]?.customerAmount).toBe("80.00");
    expect(priced.total).toBe("180.00");
  });

  it("keeps an unselected optional line out of the total", () => {
    const priced = priceEstimate({
      currencyScale: 2,
      adjustments: [],
      lines: [
        line({ id: "base", method: "fixed", unitPrice: "100", unitCost: "40" }),
        line({ id: "option", method: "fixed", unitPrice: "80", unitCost: "20", optional: true, selected: false }),
      ],
    });
    expect(priced.lines[1]?.included).toBe(false);
    expect(priced.total).toBe("100.00");
    const displayed = priced.lines
      .filter((item) => item.included)
      .reduce((sum, item) => sum.plus(item.customerAmount).plus(item.taxAmount), new Decimal(0));
    expect(priced.total).toBe(displayed.toFixed(2));
  });

  it("makes the total equal the displayed lines after an estimate adjustment", () => {
    const priced = priceEstimate({
      currencyScale: 2,
      adjustments: [{ kind: "fixed", value: "-10" }],
      lines: [
        line({ id: "a", method: "fixed", unitPrice: "40", unitCost: "10", taxRate: "0.05" }),
        line({ id: "b", method: "fixed", unitPrice: "60", unitCost: "20", taxRate: "0.05" }),
      ],
    });
    expect(priced.subtotal).toBe("90.00");
    expect(priced.tax).toBe("5.00");
    expect(priced.total).toBe("95.00");
  });

  it("derives area from length and width without a model", () => {
    expect(deriveArea("12", "14")).toBe("168");
  });

  it("derives floor, ceiling, perimeter, and gross walls from 12 by 14 by 8", () => {
    expect(deriveRoomQuantities({ length: "12", width: "14", height: "8", unit: "ft" })).toEqual({
      lengthFt: "12",
      widthFt: "14",
      heightFt: "8",
      floorSf: "168",
      ceilingSf: "168",
      perimeterLf: "52",
      wallSf: "416",
    });
  });

  it("converts inches and meters to feet before deriving room quantities", () => {
    const inches = deriveRoomQuantities({ length: "144", width: "168", height: "96", unit: "in" });
    expect(inches.floorSf).toBe("168");
    expect(inches.perimeterLf).toBe("52");
    expect(inches.wallSf).toBe("416");
    const meters = deriveRoomQuantities({ length: "3.048", width: "3.048", height: "2.4384", unit: "m" });
    expect(meters.lengthFt).toBe("10");
    expect(meters.floorSf).toBe("100");
  });

  it("prefers feet unless the company chose metric", () => {
    expect(preferredLengthUnit(undefined)).toBe("ft");
    expect(preferredLengthUnit("IMPERIAL")).toBe("ft");
    expect(preferredLengthUnit("METRIC")).toBe("m");
    expect(convertLength("3.048", "m", "ft")).toBe("10");
    expect(convertLength("10", "ft", "m")).toBe("3.048");
    expect(convertRoomSize({ length: "3.048", width: "4.2672", height: "2.4384", unit: "m" }, "ft")).toEqual({
      length: "10",
      width: "14",
      height: "8",
      unit: "ft",
    });
  });

  it("rejects a non-decimal room dimension", () => {
    expect(() => deriveRoomQuantities({ length: "1e2", width: "14", height: "8", unit: "ft" })).toThrow(
      /decimal/i,
    );
  });

  it("reads the minor-unit scale from the currency", () => {
    expect(currencyScale("USD")).toBe(2);
    expect(currencyScale("JPY")).toBe(0);
    expect(() => currencyScale("XYZ")).toThrow(/minor-unit/);
  });
});

describe("price book matching", () => {
  const items = [
    { id: "exact", name: "Install toilet" },
    { id: "other", name: "Toilet supply" },
  ];

  it("lets an exact item beat an embedding suggestion", () => {
    const match = matchPriceBook({
      query: "Install toilet",
      selectedItemId: null,
      items,
      synonyms: [],
      history: [],
      embeddingItemId: "other",
    });
    expect(match).toEqual({ kind: "exact", itemId: "exact", verified: true });
  });

  it("keeps an embedding match unverified", () => {
    const match = matchPriceBook({
      query: "set the commode",
      selectedItemId: null,
      items,
      synonyms: [],
      history: [],
      embeddingItemId: "exact",
    });
    expect(match.kind).toBe("suggestion");
    expect(match.verified).toBe(false);
  });
});

describe("csv import", () => {
  it("rejects a scientific number and accepts a decimal cost", () => {
    const preview = parsePriceBookCsv(
      ["category,name,unit,unitCost,unitPrice,method,rate,taxClass,synonyms", "Plumbing,Install toilet,ea,1e2,250,unit,0.25,standard,commode"].join(
        "\n",
      ),
    );
    expect(preview.errors[0]?.message).toMatch(/decimal/i);
    const good = parsePriceBookCsv(
      "category,name,unit,unitCost,unitPrice,method,rate,taxClass,synonyms\nPlumbing,Install toilet,ea,100,250,unit,0.25,standard,commode",
    );
    expect(good.rows[0]?.unitCost).toBe("100");
    expect(good.errors).toEqual([]);
  });
});
