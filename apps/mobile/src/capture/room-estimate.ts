/**
 * Groups a priced draft by room for display. The server prices every line. This file only adds up
 * the amounts the server already returned, with integer math so no binary float touches money.
 */
export type RoomEstimateLine = {
  id: string;
  sectionId: string;
  customerAmount: string | null;
  requiresReview: boolean;
  unapproved?: boolean;
};

export type RoomEstimateGroup<Line extends RoomEstimateLine> = {
  id: string;
  name: string;
  lines: Line[];
  /** Sum of the priced lines in this room, before adjustments and tax. Null when none is priced. */
  subtotal: string | null;
  /** Lines with no price yet. A room with any of these is not fully priced. */
  unpricedCount: number;
  reviewCount: number;
};

function parseDecimal(value: string): { units: bigint; scale: number } | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) {
    return null;
  }
  const fraction = match[3] ?? "";
  const units = BigInt(`${match[2]}${fraction}`);
  return { units: match[1] ? -units : units, scale: fraction.length };
}

/** Adds base-10 strings exactly. Returns null for no values or for a value that is not a decimal. */
export function sumDecimalStrings(values: readonly string[]): string | null {
  const parsed = values.map(parseDecimal);
  if (parsed.length === 0 || parsed.some((item) => item === null)) {
    return null;
  }
  const items = parsed as { units: bigint; scale: number }[];
  const scale = Math.max(...items.map((item) => item.scale));
  const total = items.reduce(
    (sum, item) => sum + item.units * 10n ** BigInt(scale - item.scale),
    0n,
  );
  const negative = total < 0n;
  const digits = (negative ? -total : total).toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale);
  return `${negative ? "-" : ""}${whole}${scale > 0 ? `.${fraction}` : ""}`;
}

export function groupEstimateByRoom<Line extends RoomEstimateLine>(
  sections: readonly {
    id: string;
    name: string;
    areaId?: string | null;
    dimensionNote?: string | null;
    dimensionsEstimated?: boolean;
    length?: string | null;
    width?: string | null;
    height?: string | null;
    unit?: string | null;
  }[],
  lines: readonly Line[],
): (RoomEstimateGroup<Line> & {
  areaId: string | null;
  dimensionNote: string | null;
  dimensionsEstimated: boolean;
  length: string | null;
  width: string | null;
  height: string | null;
  unit: string | null;
})[] {
  const known = new Set(sections.map((section) => section.id));
  const groups = sections.map((section) => ({
    id: section.id,
    name: section.name,
    areaId: section.areaId ?? null,
    dimensionNote: section.dimensionNote ?? null,
    dimensionsEstimated: section.dimensionsEstimated ?? false,
    length: section.length ?? null,
    width: section.width ?? null,
    height: section.height ?? null,
    unit: section.unit ?? null,
  }));
  if (lines.some((line) => !known.has(line.sectionId))) {
    groups.push({
      id: "",
      name: "Other",
      areaId: null,
      dimensionNote: null,
      dimensionsEstimated: false,
      length: null,
      width: null,
      height: null,
      unit: null,
    });
  }
  return groups
    .map((group) => {
      const own = lines.filter((line) =>
        group.id === "" ? !known.has(line.sectionId) : line.sectionId === group.id,
      );
      const priced = own.flatMap((line) =>
        line.customerAmount === null ? [] : [line.customerAmount],
      );
      return {
        id: group.id,
        name: group.name,
        areaId: group.areaId,
        dimensionNote: group.dimensionNote,
        dimensionsEstimated: group.dimensionsEstimated,
        length: group.length,
        width: group.width,
        height: group.height,
        unit: group.unit,
        lines: own,
        subtotal: sumDecimalStrings(priced),
        unpricedCount: own.filter((line) => line.customerAmount === null).length,
        reviewCount: own.filter((line) => line.requiresReview).length,
      };
    })
    .filter((group) => group.lines.length > 0);
}
