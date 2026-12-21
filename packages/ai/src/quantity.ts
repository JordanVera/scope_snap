import Decimal from "decimal.js";
import type { PacketMeasurement, PacketSegment } from "./packet";
import type { Cites } from "./schemas";

export type QuantityDecision = {
  quantity: string | null;
  unit: string | null;
  origin: "STATED" | "MEASURED" | "MISSING";
  requiresReview: boolean;
};

function decimalEqual(left: string, right: string): boolean {
  try {
    return new Decimal(left).eq(new Decimal(right));
  } catch {
    return false;
  }
}

function textContainsQuantity(text: string, quantity: string): boolean {
  const normalized = quantity.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
  const pattern = new RegExp(`(?<![\\d.])${normalized.replace(".", "\\.")}(?![\\d])`);
  return pattern.test(text);
}

/**
 * Copies a quantity only when a cited measurement or transcript span already contains it.
 * This function does not multiply.
 */
export function classifyQuantity(input: {
  quantity: string | null;
  unit: string | null;
  cites: Cites;
  segments: PacketSegment[];
  measurements: PacketMeasurement[];
}): QuantityDecision {
  const missing: QuantityDecision = {
    quantity: null,
    unit: input.unit,
    origin: "MISSING",
    requiresReview: true,
  };
  if (!input.quantity || !/^-?\d+(\.\d+)?$/.test(input.quantity)) {
    return missing;
  }

  const citedMeasurements = input.measurements.filter((measurement) =>
    input.cites.measurementIds.includes(measurement.id),
  );
  const matched = citedMeasurements.find(
    (measurement) =>
      decimalEqual(measurement.quantity, input.quantity ?? "") &&
      (!input.unit || measurement.unit.toLowerCase() === input.unit.toLowerCase()),
  );
  if (matched) {
    return {
      quantity: new Decimal(matched.quantity).toFixed(),
      unit: matched.unit,
      origin: "MEASURED",
      requiresReview: false,
    };
  }

  const citedText = input.segments
    .filter((segment) => input.cites.transcriptSegmentIds.includes(segment.id))
    .map((segment) => segment.text)
    .join(" ");
  if (citedText && textContainsQuantity(citedText, input.quantity)) {
    return {
      quantity: new Decimal(input.quantity).toFixed(),
      unit: input.unit,
      origin: "STATED",
      requiresReview: false,
    };
  }

  return missing;
}
