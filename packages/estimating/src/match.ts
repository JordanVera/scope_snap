export type PriceMatch =
  | { kind: "selected" | "exact" | "synonym" | "history"; itemId: string; verified: true }
  | { kind: "suggestion"; itemId: string; verified: false }
  | { kind: "unpriced"; verified: false };

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function matchPriceBook(input: {
  query: string;
  selectedItemId: string | null;
  items: { id: string; name: string }[];
  synonyms: { phrase: string; itemId: string }[];
  history: { phrase: string; itemId: string }[];
  embeddingItemId: string | null;
}): PriceMatch {
  if (input.selectedItemId && input.items.some((item) => item.id === input.selectedItemId)) {
    return { kind: "selected", itemId: input.selectedItemId, verified: true };
  }
  const query = normalize(input.query);
  const exact = input.items.find((item) => normalize(item.name) === query);
  if (exact) {
    return { kind: "exact", itemId: exact.id, verified: true };
  }
  const synonym = input.synonyms.find((row) => normalize(row.phrase) === query);
  if (synonym && input.items.some((item) => item.id === synonym.itemId)) {
    return { kind: "synonym", itemId: synonym.itemId, verified: true };
  }
  const prior = input.history.find((row) => normalize(row.phrase) === query);
  if (prior && input.items.some((item) => item.id === prior.itemId)) {
    return { kind: "history", itemId: prior.itemId, verified: true };
  }
  if (input.embeddingItemId && input.items.some((item) => item.id === input.embeddingItemId)) {
    return { kind: "suggestion", itemId: input.embeddingItemId, verified: false };
  }
  return { kind: "unpriced", verified: false };
}
