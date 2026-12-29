import Decimal from "decimal.js";

export type CheckCode =
  | "DUPLICATE"
  | "MISSING_QUANTITY"
  | "CONFLICTING_MEASUREMENT"
  | "CRITICAL_QUESTION"
  | "UNSUPPORTED_ASSUMPTION"
  | "UNKNOWN_EVIDENCE"
  | "ESTIMATED_DIMENSIONS";

export type ScopeCheckDraft = {
  code: CheckCode;
  message: string;
  itemTitle: string | null;
};

export function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

export function reviewChecks(input: {
  items: { title: string; areaId: string | null; quantity: string | null; requiresReview: boolean }[];
  measurements: { areaId: string | null; unit: string; quantity: string }[];
  questions: { body: string; critical: boolean; status: "OPEN" | "ANSWERED" | "DISMISSED" }[];
  assumptions: { body: string; reviewState: "SUGGESTED" | "APPROVED" | "REJECTED" | "EDITED" }[];
  droppedUnknown: number;
  estimatedRooms?: { areaId: string; label: string }[];
}): ScopeCheckDraft[] {
  const checks: ScopeCheckDraft[] = [];
  const seen = new Map<string, string>();
  for (const item of input.items) {
    const key = `${item.areaId ?? ""}:${normalizeTitle(item.title)}`;
    const prior = seen.get(key);
    if (prior) {
      checks.push({
        code: "DUPLICATE",
        message: "Two scope lines in the same area use the same title.",
        itemTitle: item.title,
      });
    } else {
      seen.set(key, item.title);
    }
    if (!item.quantity) {
      checks.push({
        code: "MISSING_QUANTITY",
        message: "This line has no quantity from a measurement or a spoken number.",
        itemTitle: item.title,
      });
    }
  }

  const groups = new Map<string, string[]>();
  for (const measurement of input.measurements) {
    const key = `${measurement.areaId ?? ""}:${measurement.unit.toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(measurement.quantity);
    groups.set(key, list);
  }
  for (const [key, quantities] of groups) {
    const first = quantities[0];
    if (!first) {
      continue;
    }
    const conflict = quantities.some((quantity) => !new Decimal(quantity).eq(new Decimal(first)));
    if (conflict) {
      checks.push({
        code: "CONFLICTING_MEASUREMENT",
        message: `Measurements disagree for ${key.split(":")[1] ?? "a unit"}.`,
        itemTitle: null,
      });
    }
  }

  for (const question of input.questions) {
    if (question.critical && question.status === "OPEN") {
      checks.push({
        code: "CRITICAL_QUESTION",
        message: "A question that changes scope or price is still open.",
        itemTitle: null,
      });
    }
  }

  for (const assumption of input.assumptions) {
    if (assumption.reviewState !== "APPROVED" && assumption.reviewState !== "EDITED") {
      checks.push({
        code: "UNSUPPORTED_ASSUMPTION",
        message: "An assumption is still waiting for a person.",
        itemTitle: null,
      });
    }
  }

  if (input.droppedUnknown > 0) {
    checks.push({
      code: "UNKNOWN_EVIDENCE",
      message: "The model cited evidence that was not in the packet. Those links were removed.",
      itemTitle: null,
    });
  }

  for (const room of input.estimatedRooms ?? []) {
    checks.push({
      code: "ESTIMATED_DIMENSIONS",
      message: `${room.label} uses an estimated room size. Confirm the length, width, and height.`,
      itemTitle: null,
    });
  }

  return checks;
}
