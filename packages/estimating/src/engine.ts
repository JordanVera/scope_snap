import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const pricingMethods = [
  "fixed",
  "unit",
  "labor_only",
  "material_only",
  "combined",
  "allowance",
  "cost_plus",
  "markup",
  "target_margin",
] as const;

export type PricingMethod = (typeof pricingMethods)[number];

export const lineTypes = [
  "labor",
  "materials",
  "equipment",
  "subcontractor",
  "combined",
  "allowance",
  "fixed",
  "discount",
  "optional",
  "contingency",
  "custom",
] as const;

export type LineType = (typeof lineTypes)[number];

export class EstimateMathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EstimateMathError";
  }
}

export type PricedLineInput = {
  id: string;
  quantity: string;
  unitCost: string;
  unitPrice: string | null;
  method: PricingMethod;
  markupRate: string | null;
  marginRate: string | null;
  discountKind: "percent" | "fixed" | null;
  discountValue: string | null;
  minimumCharge: string | null;
  taxRate: string;
  optional: boolean;
  selected: boolean;
  /** Kept for older drafts. Generated lines are included in the total. */
  unapproved?: boolean;
};

export type PricedLine = {
  id: string;
  extendedCost: string;
  customerAmount: string;
  taxAmount: string;
  included: boolean;
};

export type EstimateAdjustmentInput = {
  kind: "percent" | "fixed";
  value: string;
};

export type PricedEstimate = {
  lines: PricedLine[];
  subtotal: string;
  adjustment: string;
  tax: string;
  total: string;
};

function money(value: Decimal, scale: number): Decimal {
  return value.toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
}

function parse(value: string, label: string): Decimal {
  try {
    const decimal = new Decimal(value);
    if (!decimal.isFinite()) {
      throw new Error("not finite");
    }
    return decimal;
  } catch {
    throw new EstimateMathError(`${label} is not a decimal.`);
  }
}

function sellingPrice(line: PricedLineInput, extendedCost: Decimal, quantity: Decimal): Decimal {
  if (line.method === "markup" || line.method === "cost_plus") {
    const rate = parse(line.markupRate ?? "0", "Markup");
    return extendedCost.mul(new Decimal(1).plus(rate));
  }
  if (line.method === "target_margin") {
    const rate = parse(line.marginRate ?? "0", "Margin");
    if (rate.gte(1)) {
      throw new EstimateMathError("A margin greater than or equal to 1 is rejected.");
    }
    return extendedCost.div(new Decimal(1).minus(rate));
  }
  const unitPrice = parse(line.unitPrice ?? "0", "Unit price");
  return quantity.mul(unitPrice);
}

export function priceLine(line: PricedLineInput, currencyScale: number): PricedLine {
  const included = !line.optional || line.selected;
  const quantity = parse(line.quantity, "Quantity");
  const unitCost = parse(line.unitCost, "Unit cost");
  const extendedCost = quantity.mul(unitCost).toDecimalPlaces(8, Decimal.ROUND_HALF_UP);
  let sell = sellingPrice(line, extendedCost, quantity).toDecimalPlaces(8, Decimal.ROUND_HALF_UP);
  if (line.discountKind && line.discountValue) {
    const discount = parse(line.discountValue, "Discount");
    sell =
      line.discountKind === "percent" ? sell.mul(new Decimal(1).minus(discount)) : sell.minus(discount);
  }
  if (line.minimumCharge) {
    const minimum = parse(line.minimumCharge, "Minimum charge");
    if (sell.lt(minimum)) {
      sell = minimum;
    }
  }
  const customerAmount = included ? money(sell, currencyScale) : new Decimal(0);
  const taxRate = parse(line.taxRate, "Tax");
  const taxAmount = included ? money(customerAmount.mul(taxRate), currencyScale) : new Decimal(0);
  return {
    id: line.id,
    extendedCost: extendedCost.toFixed(8),
    customerAmount: customerAmount.toFixed(currencyScale),
    taxAmount: taxAmount.toFixed(currencyScale),
    included,
  };
}

export function priceEstimate(input: {
  lines: PricedLineInput[];
  adjustments: EstimateAdjustmentInput[];
  currencyScale: number;
}): PricedEstimate {
  const lines = input.lines.map((line) => priceLine(line, input.currencyScale));
  let subtotal = lines.reduce(
    (sum, line) => sum.plus(line.included ? line.customerAmount : "0"),
    new Decimal(0),
  );
  const tax = lines.reduce((sum, line) => sum.plus(line.included ? line.taxAmount : "0"), new Decimal(0));
  for (const adjustment of input.adjustments) {
    const value = parse(adjustment.value, "Adjustment");
    subtotal =
      adjustment.kind === "percent" ? subtotal.mul(new Decimal(1).plus(value)) : subtotal.plus(value);
  }
  const rounded = money(subtotal, input.currencyScale);
  return {
    lines,
    subtotal: rounded.toFixed(input.currencyScale),
    adjustment: rounded.minus(lines.reduce((sum, line) => sum.plus(line.included ? line.customerAmount : "0"), new Decimal(0))).toFixed(input.currencyScale),
    tax: tax.toFixed(input.currencyScale),
    total: rounded.plus(tax).toFixed(input.currencyScale),
  };
}

export function moneyEqual(left: string, right: string): boolean {
  return parse(left, "Amount").eq(parse(right, "Amount"));
}

export function formatMoney(value: string, currencyCode: string): string {
  const scale = currencyScale(currencyCode);
  return parse(value, "Amount").toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed(scale);
}

export function deriveArea(length: string, width: string): string {
  return parse(length, "Length").mul(parse(width, "Width")).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed();
}

const decimalPattern = /^-?\d+(\.\d+)?$/;
const feetPerMeter = new Decimal("0.3048");

export type RoomQuantities = {
  lengthFt: string;
  widthFt: string;
  heightFt: string | null;
  floorSf: string;
  ceilingSf: string;
  perimeterLf: string;
  wallSf: string | null;
};

function quantity(value: string, scale = 4): string {
  return new Decimal(value).toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed();
}

export type MeasurementSystemName = "IMPERIAL" | "METRIC";
export type PreferredLengthUnit = "ft" | "m";

/** Feet unless the company chose metric on the settings page. */
export function preferredLengthUnit(
  system: MeasurementSystemName | string | null | undefined,
): PreferredLengthUnit {
  return system === "METRIC" ? "m" : "ft";
}

/** Converts a stated length into feet. Inches and meters are accepted. */
export function toFeet(value: string, unit: string): string {
  if (!decimalPattern.test(value)) {
    throw new EstimateMathError("Length is not a decimal.");
  }
  const amount = parse(value, "Length");
  if (amount.lte(0)) {
    throw new EstimateMathError("Length must be greater than zero.");
  }
  const normalized = unit.trim().toLowerCase();
  if (normalized === "ft" || normalized === "feet" || normalized === "foot") {
    return quantity(amount.toFixed());
  }
  if (normalized === "in" || normalized === "inch" || normalized === "inches") {
    return quantity(amount.div(12).toFixed());
  }
  if (normalized === "m" || normalized === "meter" || normalized === "meters") {
    return quantity(amount.div(feetPerMeter).toFixed());
  }
  throw new EstimateMathError(`${unit} cannot be converted to feet.`);
}

/** Converts a stated length into the company unit. Decimal arithmetic only. */
export function convertLength(value: string, fromUnit: string, toUnit: string): string {
  const feet = toFeet(value, fromUnit);
  const target = toUnit.trim().toLowerCase();
  if (target === "ft" || target === "feet" || target === "foot") {
    return feet;
  }
  if (target === "m" || target === "meter" || target === "meters") {
    return quantity(new Decimal(feet).mul(feetPerMeter).toFixed());
  }
  throw new EstimateMathError(`${toUnit} is not a supported length unit.`);
}

export function convertRoomSize<
  T extends { length: string; width: string; height: string | null; unit: string },
>(room: T, targetUnit: PreferredLengthUnit): T {
  try {
    return {
      ...room,
      length: convertLength(room.length, room.unit, targetUnit),
      width: convertLength(room.width, room.unit, targetUnit),
      height: room.height ? convertLength(room.height, room.unit, targetUnit) : null,
      unit: targetUnit,
    };
  } catch {
    return room;
  }
}

/**
 * Rectangular-room quantities from length, width, and optional height.
 * Wall area is gross. Openings are not deducted. The model does not do this arithmetic.
 */
export function deriveRoomQuantities(input: {
  length: string;
  width: string;
  height?: string | null;
  unit: string;
}): RoomQuantities {
  const lengthFt = toFeet(input.length, input.unit);
  const widthFt = toFeet(input.width, input.unit);
  const heightFt =
    input.height && input.height.trim().length > 0 ? toFeet(input.height, input.unit) : null;
  const floorSf = deriveArea(lengthFt, widthFt);
  const perimeterLf = quantity(
    new Decimal(lengthFt).plus(widthFt).mul(2).toFixed(),
  );
  return {
    lengthFt,
    widthFt,
    heightFt,
    floorSf,
    ceilingSf: floorSf,
    perimeterLf,
    wallSf: heightFt ? quantity(new Decimal(perimeterLf).mul(heightFt).toFixed()) : null,
  };
}

const minorUnits: Record<string, number> = {
  AUD: 2,
  CAD: 2,
  EUR: 2,
  GBP: 2,
  JPY: 0,
  USD: 2,
};

export function currencyScale(currencyCode: string): number {
  const scale = minorUnits[currencyCode];
  if (scale === undefined) {
    throw new EstimateMathError(`${currencyCode} has no minor-unit scale.`);
  }
  return scale;
}
