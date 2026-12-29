import { deriveRoomQuantities, type RoomQuantities } from "./engine";

export const scopeSurfaces = [
  "floor",
  "walls",
  "ceiling",
  "perimeter",
  "count",
  "explicit",
] as const;

export type ScopeSurface = (typeof scopeSurfaces)[number];

export type QuantityOriginName = "STATED" | "MEASURED" | "MISSING" | "DERIVED" | "ESTIMATED";

export type RoomSize = {
  length: string;
  width: string;
  height: string | null;
  unit: string;
  lengthOrigin: "STATED" | "MEASURED" | "ESTIMATED";
  widthOrigin: "STATED" | "MEASURED" | "ESTIMATED";
  heightOrigin: "STATED" | "MEASURED" | "ESTIMATED" | null;
};

export type AppliedQuantity = {
  quantity: string | null;
  unit: string | null;
  origin: QuantityOriginName;
  requiresReview: boolean;
  surface: ScopeSurface | null;
};

function isSurface(value: string | null | undefined): value is ScopeSurface {
  return scopeSurfaces.includes(value as ScopeSurface);
}

function unitKind(unit: string | null): "SF" | "LF" | "EA" | null {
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
  return null;
}

/** Conservative title fallback when the model omitted a surface. */
export function inferSurface(input: {
  surface?: string | null;
  title: string;
  unit: string | null;
}): ScopeSurface | null {
  if (isSurface(input.surface)) {
    return input.surface;
  }
  const title = input.title.trim().toLowerCase();
  if (/\b(baseboard|base board|base shoe|cove base)\b/.test(title) || /\bbase\b/.test(title)) {
    return "perimeter";
  }
  if (/\bceilings?\b/.test(title)) {
    return "ceiling";
  }
  if (/\b(floors?|flooring)\b/.test(title)) {
    return "floor";
  }
  if (/\bwalls?\b/.test(title)) {
    return "walls";
  }
  if (/\b(doors?|windows?|trim|fixtures?)\b/.test(title) || unitKind(input.unit) === "EA") {
    return "count";
  }
  if (
    /\bpaint(?:ing)?\b/.test(title) &&
    (unitKind(input.unit) === "SF" || input.unit === null)
  ) {
    return "walls";
  }
  return null;
}

function estimatedAxis(origin: RoomSize["lengthOrigin"] | RoomSize["heightOrigin"]): boolean {
  return origin === "ESTIMATED";
}

function quantityForSurface(
  surface: ScopeSurface,
  quantities: RoomQuantities,
  room: RoomSize,
): { quantity: string; unit: string; estimated: boolean } | null {
  if (surface === "floor") {
    return {
      quantity: quantities.floorSf,
      unit: "SF",
      estimated: estimatedAxis(room.lengthOrigin) || estimatedAxis(room.widthOrigin),
    };
  }
  if (surface === "ceiling") {
    return {
      quantity: quantities.ceilingSf,
      unit: "SF",
      estimated: estimatedAxis(room.lengthOrigin) || estimatedAxis(room.widthOrigin),
    };
  }
  if (surface === "perimeter") {
    return {
      quantity: quantities.perimeterLf,
      unit: "LF",
      estimated: estimatedAxis(room.lengthOrigin) || estimatedAxis(room.widthOrigin),
    };
  }
  if (surface === "walls") {
    if (!quantities.wallSf) {
      return null;
    }
    return {
      quantity: quantities.wallSf,
      unit: "SF",
      estimated:
        estimatedAxis(room.lengthOrigin) ||
        estimatedAxis(room.widthOrigin) ||
        estimatedAxis(room.heightOrigin),
    };
  }
  return null;
}

/**
 * Fills a missing SF or LF quantity from room geometry. A stated or measured quantity stays.
 * Count and explicit lines are left alone. Room size does not invent a count.
 */
export function applyRoomQuantity(input: {
  quantity: string | null;
  unit: string | null;
  origin: QuantityOriginName;
  requiresReview: boolean;
  surface?: string | null;
  title: string;
  room: RoomSize | null;
}): AppliedQuantity {
  const surface = inferSurface({
    surface: input.surface,
    title: input.title,
    unit: input.unit,
  });
  if (input.origin === "STATED" || input.origin === "MEASURED") {
    return {
      quantity: input.quantity,
      unit: input.unit,
      origin: input.origin,
      requiresReview: input.requiresReview,
      surface,
    };
  }
  if (surface === "count" || surface === "explicit" || !input.room || !surface) {
    if (
      input.origin === "DERIVED" ||
      (input.origin === "ESTIMATED" && surface !== "count")
    ) {
      return {
        quantity: null,
        unit: input.unit,
        origin: "MISSING",
        requiresReview: true,
        surface,
      };
    }
    return {
      quantity: input.quantity,
      unit: input.unit,
      origin: input.origin,
      requiresReview: input.requiresReview,
      surface,
    };
  }
  if (input.quantity && input.origin !== "MISSING" && input.origin !== "DERIVED" && input.origin !== "ESTIMATED") {
    return {
      quantity: input.quantity,
      unit: input.unit,
      origin: input.origin,
      requiresReview: input.requiresReview,
      surface,
    };
  }
  let quantities: RoomQuantities;
  try {
    quantities = deriveRoomQuantities({
      length: input.room.length,
      width: input.room.width,
      height: input.room.height,
      unit: input.room.unit,
    });
  } catch {
    return {
      quantity: input.quantity,
      unit: input.unit,
      origin: input.origin,
      requiresReview: true,
      surface,
    };
  }
  const applied = quantityForSurface(surface, quantities, input.room);
  if (!applied) {
    return {
      quantity: input.quantity,
      unit: input.unit,
      origin: input.quantity ? input.origin : "MISSING",
      requiresReview: true,
      surface,
    };
  }
  return {
    quantity: applied.quantity,
    unit: applied.unit,
    origin: applied.estimated ? "ESTIMATED" : "DERIVED",
    requiresReview: applied.estimated,
    surface,
  };
}

export function formatRoomDimensionNote(input: {
  length: string;
  width: string;
  height: string | null;
  unit: string;
  estimated: boolean;
  quantities: RoomQuantities;
}): string {
  const size = input.height
    ? `${input.length} × ${input.width} × ${input.height} ${input.unit}`
    : `${input.length} × ${input.width} ${input.unit}`;
  const walls = input.quantities.wallSf ? ` · Walls ${input.quantities.wallSf} SF` : "";
  const label = input.estimated ? "Estimated" : "Measured";
  return `${label} ${size} · Floor ${input.quantities.floorSf} SF · Ceiling ${input.quantities.ceilingSf} SF${walls} · Base ${input.quantities.perimeterLf} LF`;
}
