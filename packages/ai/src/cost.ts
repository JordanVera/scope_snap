import Decimal from "decimal.js";
import { tokenPrices } from "./catalog";

export function estimateTokenCost(modelId: string, inputTokens: number, outputTokens: number): string {
  const price = tokenPrices[modelId];
  if (!price || inputTokens < 0 || outputTokens < 0) {
    return "0";
  }
  return new Decimal(price.input)
    .mul(inputTokens)
    .plus(new Decimal(price.output).mul(outputTokens))
    .toFixed(4);
}
