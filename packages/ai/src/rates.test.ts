import { describe, expect, it } from "vitest";
import { mockBanner } from "./catalog";
import { mockRates } from "./mock";
import { parseRatesOutput, unitPriceForTier } from "./rates";
import { ratesOutputSchema } from "./schemas";

describe("regional rates", () => {
  it("rejects a non-decimal unit rate", () => {
    expect(() =>
      ratesOutputSchema.parse({
        finishTier: "standard",
        locality: "Austin, TX",
        items: [
          {
            scopeItemId: "item",
            unit: "SF",
            basis: "SF",
            standardUnitPrice: "1.25/sf",
            highEndUnitPrice: "2.00",
          },
        ],
      }),
    ).toThrow();
  });

  it("keeps decimal rates and ignores a missing line total", () => {
    const parsed = parseRatesOutput({
      finishTier: "high_end",
      locality: "Houston, TX",
      items: [
        {
          scopeItemId: "item",
          unit: "SF",
          basis: "SF",
          standardUnitPrice: "1.25",
          highEndUnitPrice: "2.50",
        },
      ],
    });
    expect(unitPriceForTier(parsed.items[0]!, "high_end")).toBe("2.50");
    expect(parsed).not.toHaveProperty("total");
  });

  it("labels mock rates as sample data", () => {
    const mock = mockRates([{ id: "item", unit: "SF" }], "Austin, TX");
    expect(mock.items[0]?.standardUnitPrice).toBe("1.00");
    expect(mockBanner).toMatch(/Sample/);
  });
});
