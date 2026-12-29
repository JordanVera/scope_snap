import Decimal from "decimal.js";
import type { PacketMeasurement, PacketSegment } from "./packet";
import type { Cites } from "./schemas";

export type QuantityDecision = {
  quantity: string | null;
  unit: string | null;
  origin: "STATED" | "MEASURED" | "MISSING" | "ESTIMATED";
  requiresReview: boolean;
};

const ONES: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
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

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9.\s-]/g, " ")
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function readSpokenNumber(words: string[], start: number): { value: number; next: number } | null {
  const first = words[start];
  if (!first) return null;
  if (first === "a" || first === "an") {
    const next = words[start + 1];
    if (next === "pair" || next === "couple") return { value: 2, next: start + 2 };
    if (next === "dozen") return { value: 12, next: start + 2 };
    if (next === "hundred") return { value: 100, next: start + 2 };
    return null;
  }
  if (first === "both" || first === "pair" || first === "couple") {
    return { value: 2, next: start + 1 };
  }
  if (first === "dozen") return { value: 12, next: start + 1 };
  if (first === "half" && (words[start + 1] === "a" || words[start + 1] === "an") && words[start + 2] === "dozen") {
    return { value: 6, next: start + 3 };
  }
  if (first === "half" && words[start + 1] === "dozen") {
    return { value: 6, next: start + 2 };
  }

  let index = start;
  let total = 0;
  let current = 0;
  let seen = false;
  while (index < words.length) {
    const word = words[index]!;
    if (word in ONES) {
      current += ONES[word]!;
      seen = true;
      index += 1;
      continue;
    }
    if (word in TENS) {
      current += TENS[word]!;
      seen = true;
      index += 1;
      continue;
    }
    if (word === "hundred" && seen) {
      current = (current || 1) * 100;
      index += 1;
      continue;
    }
    break;
  }
  if (!seen) return null;
  total += current;
  return { value: total, next: index };
}

export function spokenQuantities(text: string): string[] {
  const words = tokens(text);
  const found = new Set<string>();
  for (let index = 0; index < words.length; index += 1) {
    const parsed = readSpokenNumber(words, index);
    if (!parsed) continue;
    found.add(new Decimal(parsed.value).toFixed());
    index = parsed.next - 1;
  }
  return [...found];
}

function textContainsSpokenQuantity(text: string, quantity: string): boolean {
  return spokenQuantities(text).some((spoken) => decimalEqual(spoken, quantity));
}

function unitKind(unit: string | null): "SF" | "LF" | "EA" | "LS" | null {
  if (!unit) return null;
  const normalized = unit.trim().toLowerCase();
  if (normalized === "sf" || normalized === "sq ft" || normalized === "sqft" || normalized === "sq. ft.") {
    return "SF";
  }
  if (normalized === "lf" || normalized === "ln ft" || normalized === "lin ft") {
    return "LF";
  }
  if (
    normalized === "ea" ||
    normalized === "each" ||
    normalized === "count" ||
    normalized === "door" ||
    normalized === "doors" ||
    normalized === "window" ||
    normalized === "windows"
  ) {
    return "EA";
  }
  if (
    normalized === "ls" ||
    normalized === "lump" ||
    normalized === "lump sum" ||
    normalized === "lumpsum" ||
    normalized === "job"
  ) {
    return "LS";
  }
  return null;
}

function isCountLine(input: { surface?: string | null; unit: string | null; title?: string | null }): boolean {
  if (input.surface === "count") return true;
  const unit = input.unit?.trim().toLowerCase() ?? "";
  if (unit === "door" || unit === "doors" || unit === "window" || unit === "windows") {
    return true;
  }
  const title = input.title?.trim().toLowerCase() ?? "";
  return /\b(doors?|windows?|fixtures?|trim)\b/.test(title);
}

function isRoomSurface(surface: string | null | undefined): boolean {
  return surface === "floor" || surface === "walls" || surface === "ceiling" || surface === "perimeter";
}

function honestEachService(input: {
  surface?: string | null;
  unit: string | null;
  title?: string | null;
}): boolean {
  if (isCountLine(input) || isRoomSurface(input.surface)) return false;
  const kind = unitKind(input.unit);
  if (kind === "SF" || kind === "LF") return false;
  if (kind === "EA" || kind === "LS") return true;
  return input.surface === "explicit" && kind === null;
}

function citedEvidence(cites: Cites, evidenceIds: readonly string[] | undefined): boolean {
  if (!evidenceIds || evidenceIds.length === 0) return false;
  const known = new Set(evidenceIds);
  return cites.evidenceIds.some((id) => known.has(id));
}

function stated(quantity: string, unit: string | null): QuantityDecision {
  return {
    quantity: new Decimal(quantity).toFixed(),
    unit,
    origin: "STATED",
    requiresReview: false,
  };
}

/**
 * Copies a quantity only when a cited measurement or transcript span already contains it.
 * Spoken number words count as a cited source. This function does not multiply.
 * A photo-cited count may be kept as ESTIMATED. A stated each/lump-sum job may be quantity 1.
 */
export function classifyQuantity(input: {
  quantity: string | null;
  unit: string | null;
  cites: Cites;
  segments: PacketSegment[];
  measurements: PacketMeasurement[];
  evidenceIds?: readonly string[];
  title?: string | null;
  surface?: string | null;
}): QuantityDecision {
  const missing: QuantityDecision = {
    quantity: null,
    unit: input.unit,
    origin: "MISSING",
    requiresReview: true,
  };

  const citedMeasurements = input.measurements.filter((measurement) =>
    input.cites.measurementIds.includes(measurement.id),
  );
  const citedText = input.segments
    .filter((segment) => input.cites.transcriptSegmentIds.includes(segment.id))
    .map((segment) => segment.text)
    .join(" ");

  const modelQuantity =
    input.quantity && /^-?\d+(\.\d+)?$/.test(input.quantity) ? input.quantity : null;

  if (modelQuantity) {
    const matched = citedMeasurements.find(
      (measurement) =>
        decimalEqual(measurement.quantity, modelQuantity) &&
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

    if (
      citedText &&
      (textContainsQuantity(citedText, modelQuantity) ||
        textContainsSpokenQuantity(citedText, modelQuantity))
    ) {
      return stated(modelQuantity, input.unit);
    }
  }

  if (
    citedText &&
    honestEachService(input) &&
    (!modelQuantity || decimalEqual(modelQuantity, "1"))
  ) {
    return stated("1", input.unit ?? "ea");
  }

  if (
    modelQuantity &&
    isCountLine(input) &&
    citedEvidence(input.cites, input.evidenceIds)
  ) {
    return {
      quantity: new Decimal(modelQuantity).toFixed(),
      unit: input.unit,
      origin: "ESTIMATED",
      requiresReview: true,
    };
  }

  return missing;
}
