import { parseRatesOutput, unitPriceForTier, type RatesOutput } from "@scopesnap/ai";

export type RateLocation = {
  locality: string;
  source: "property" | "service_area";
};

const placeholderAddress = "Address to be added";

function clean(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

export function propertyAddressIsReal(property: {
  line1: string;
  city: string;
  region: string;
  postalCode: string;
}): boolean {
  const line1 = clean(property.line1);
  if (!line1 || line1 === placeholderAddress) {
    return Boolean(clean(property.city) || clean(property.region) || clean(property.postalCode));
  }
  return true;
}

export function formatPropertyAddress(property: {
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postalCode: string;
}): string {
  if (!propertyAddressIsReal(property) && clean(property.line1) === placeholderAddress) {
    return "";
  }
  return [property.line1, property.line2, property.city, property.region, property.postalCode]
    .map((part) => clean(part))
    .filter(Boolean)
    .join(", ");
}

export function resolveRateLocation(
  property: {
    line1: string;
    city: string;
    region: string;
    postalCode: string;
  } | null,
  settings: {
    serviceCity: string | null;
    serviceRegion: string | null;
    servicePostalCode: string | null;
  } | null,
): RateLocation | null {
  if (property && propertyAddressIsReal(property)) {
    const locality = [property.city, property.region, property.postalCode]
      .map((part) => clean(part))
      .filter(Boolean)
      .join(", ");
    if (locality) {
      return { locality, source: "property" };
    }
    const line1 = clean(property.line1);
    if (line1 && line1 !== placeholderAddress) {
      return { locality: line1, source: "property" };
    }
  }
  const service = [
    settings?.serviceCity,
    settings?.serviceRegion,
    settings?.servicePostalCode,
  ]
    .map((part) => clean(part))
    .filter(Boolean)
    .join(", ");
  return service ? { locality: service, source: "service_area" } : null;
}

export function readStoredRates(value: unknown): RatesOutput | null {
  if (value === null || value === undefined) {
    return null;
  }
  try {
    return parseRatesOutput(value);
  } catch {
    return null;
  }
}

export function regionalUnitPrice(
  rates: RatesOutput | null,
  scopeItemId: string,
  tier: "standard" | "high_end",
): { unit: string; unitPrice: string } | null {
  const item = rates?.items.find((row) => row.scopeItemId === scopeItemId);
  if (!item) {
    return null;
  }
  return { unit: item.unit, unitPrice: unitPriceForTier(item, tier) };
}

export function finishTierFromDb(value: "STANDARD" | "HIGH_END" | null | undefined): "standard" | "high_end" {
  return value === "HIGH_END" ? "high_end" : "standard";
}

export function finishTierToDb(value: "standard" | "high_end"): "STANDARD" | "HIGH_END" {
  return value === "high_end" ? "HIGH_END" : "STANDARD";
}
