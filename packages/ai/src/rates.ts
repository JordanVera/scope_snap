import { ratesOutputSchema, type RatesOutput } from "./schemas";

const decimalRate = /^\d+(\.\d+)?$/;

export function parseRatesOutput(value: unknown): RatesOutput {
  const parsed = ratesOutputSchema.parse(value);
  return {
    ...parsed,
    items: parsed.items.filter(
      (item) =>
        decimalRate.test(item.standardUnitPrice) && decimalRate.test(item.highEndUnitPrice),
    ),
  };
}

export function unitPriceForTier(
  item: RatesOutput["items"][number],
  tier: "standard" | "high_end",
): string {
  return tier === "high_end" ? item.highEndUnitPrice : item.standardUnitPrice;
}
