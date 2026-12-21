import { pricingMethods, type PricingMethod } from "./engine";

export type CsvRow = {
  line: number;
  category: string;
  name: string;
  unit: string;
  unitCost: string;
  unitPrice: string;
  method: PricingMethod;
  markupRate: string | null;
  marginRate: string | null;
  taxClass: string;
  synonyms: string[];
};

export type CsvPreview = {
  rows: CsvRow[];
  errors: { line: number; message: string }[];
};

const decimal = /^-?\d+(\.\d+)?$/;

function methodOf(value: string): PricingMethod | null {
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (pricingMethods as readonly string[]).includes(normalized) ? (normalized as PricingMethod) : null;
}

export function parsePriceBookCsv(text: string): CsvPreview {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const rows: CsvRow[] = [];
  const errors: { line: number; message: string }[] = [];
  const [header, ...body] = lines;
  if (!header) {
    return { rows, errors: [{ line: 1, message: "The file is empty." }] };
  }
  body.forEach((raw, index) => {
    const line = index + 2;
    const cells = raw.split(",").map((cell) => cell.trim());
    const [category, name, unit, unitCost, unitPrice, methodCell, rate, taxClass, synonyms] = cells;
    if (!category || !name || !unit || !unitCost || !methodCell || !taxClass) {
      errors.push({ line, message: "Category, name, unit, unit cost, method, and tax class are required." });
      return;
    }
    if (!decimal.test(unitCost) || (unitPrice && !decimal.test(unitPrice)) || (rate && !decimal.test(rate))) {
      errors.push({ line, message: "Costs and rates must be base-10 decimals." });
      return;
    }
    const method = methodOf(methodCell);
    if (!method) {
      errors.push({ line, message: "The pricing method is not recognized." });
      return;
    }
    const usesMargin = method === "target_margin";
    rows.push({
      line,
      category,
      name,
      unit,
      unitCost,
      unitPrice: unitPrice && unitPrice.length > 0 ? unitPrice : unitCost,
      method,
      markupRate: usesMargin ? null : rate && rate.length > 0 ? rate : null,
      marginRate: usesMargin ? rate && rate.length > 0 ? rate : null : null,
      taxClass,
      synonyms: (synonyms ?? "")
        .split("|")
        .map((phrase) => phrase.trim())
        .filter((phrase) => phrase.length > 0),
    });
  });
  return { rows, errors };
}
