/** Recognition hints only. These words cannot add scope the speaker did not say. */
export const tradeGlossary = [
  "drywall",
  "Schluter",
  "PEX",
  "GFCI",
  "backsplash",
  "baseboard",
  "subfloor",
  "vanity",
  "grout",
  "tile",
  "quarter round",
  "recessed light",
  "dishwasher",
  "range hood",
  "LVP",
  "hardwood",
] as const;

export function phraseList(extra: string): string[] {
  const added = extra
    .split(/[\n,]/)
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.length > 0 && phrase.length <= 64);
  return [...tradeGlossary, ...added];
}
