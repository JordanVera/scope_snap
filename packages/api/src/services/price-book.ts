import { roleHasPermission } from "@scopesnap/auth";
import { getDb, Prisma } from "@scopesnap/db";
import { createId } from "@scopesnap/domain";
import {
  EstimateMathError,
  matchPriceBook,
  formatMoney,
  moneyEqual,
  parsePriceBookCsv,
  priceLine,
  type PricingMethod,
} from "@scopesnap/estimating";
import type { PriceBookItemInput } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import { badRequest, notFound, writeAudit, type Actor } from "./records";

const pricingMethodDb = {
  fixed: "FIXED",
  unit: "UNIT",
  labor_only: "LABOR_ONLY",
  material_only: "MATERIAL_ONLY",
  combined: "COMBINED",
  allowance: "ALLOWANCE",
  cost_plus: "COST_PLUS",
  markup: "MARKUP",
  target_margin: "TARGET_MARGIN",
} as const;

const engineMethod: Record<string, PricingMethod> = {
  FIXED: "fixed",
  UNIT: "unit",
  LABOR_ONLY: "labor_only",
  MATERIAL_ONLY: "material_only",
  COMBINED: "combined",
  ALLOWANCE: "allowance",
  COST_PLUS: "cost_plus",
  MARKUP: "markup",
  TARGET_MARGIN: "target_margin",
};

type VersionDraft = {
  unitCost: string;
  unitPrice: string;
  unit: string;
  method: PricingMethod;
  markupRate: string | null;
  marginRate: string | null;
  taxClass: string;
  minimumCharge: string | null;
  optional: boolean;
};

type StoredVersion = {
  unitCost: { toString(): string };
  unitPrice: { toString(): string };
  unit: string;
  pricingMethod: string;
  lineType: string;
  markupRate: { toString(): string } | null;
  marginRate: { toString(): string } | null;
  taxClass: string;
  minimumCharge: { toString(): string } | null;
  optional: boolean;
};

function assertManage(actor: Actor) {
  if (!roleHasPermission(actor.role, "price_book:manage")) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to do that." });
  }
}

function assertRead(actor: Actor) {
  if (
    !roleHasPermission(actor.role, "price_book:manage") &&
    !roleHasPermission(actor.role, "estimate:edit")
  ) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to do that." });
  }
}

function text(value: { toString(): string } | null): string | null {
  return value === null ? null : value.toString();
}

function lineTypeFor(method: PricingMethod) {
  if (method === "labor_only") return "LABOR" as const;
  if (method === "material_only") return "MATERIALS" as const;
  if (method === "allowance") return "ALLOWANCE" as const;
  if (method === "fixed") return "FIXED" as const;
  return "COMBINED" as const;
}

function rateEqual(left: { toString(): string } | null, right: string | null) {
  if (left === null || right === null) {
    return left === null && right === null;
  }
  return moneyEqual(left.toString(), right);
}

function sameVersion(current: StoredVersion, next: VersionDraft) {
  return (
    moneyEqual(current.unitCost.toString(), next.unitCost) &&
    moneyEqual(current.unitPrice.toString(), next.unitPrice) &&
    current.unit === next.unit &&
    current.pricingMethod === pricingMethodDb[next.method] &&
    current.lineType === lineTypeFor(next.method) &&
    rateEqual(current.markupRate, next.markupRate) &&
    rateEqual(current.marginRate, next.marginRate) &&
    current.taxClass === next.taxClass &&
    rateEqual(current.minimumCharge, next.minimumCharge) &&
    current.optional === next.optional
  );
}

function assertPriceable(draft: VersionDraft) {
  try {
    priceLine(
      {
        id: "check",
        quantity: "1",
        unitCost: draft.unitCost,
        unitPrice: draft.unitPrice,
        method: draft.method,
        markupRate: draft.markupRate,
        marginRate: draft.marginRate,
        discountKind: null,
        discountValue: null,
        minimumCharge: draft.minimumCharge,
        taxRate: "0",
        optional: draft.optional,
        selected: true,
      },
      2,
    );
  } catch (error) {
    if (error instanceof EstimateMathError) {
      badRequest(error.message);
    }
    throw error;
  }
}

async function knownClasses(
  db: { estimateTaxRule: Prisma.TransactionClient["estimateTaxRule"] },
  organizationId: string,
) {
  const rules = await db.estimateTaxRule.findMany({
    where: { organizationId },
    select: { taxClass: true },
  });
  return new Set(["standard", "exempt", ...rules.map((rule) => rule.taxClass)]);
}

async function ensureBook(tx: Prisma.TransactionClient, organizationId: string) {
  const existing = await tx.priceBook.findFirst({ where: { organizationId } });
  if (existing) {
    return existing;
  }
  return tx.priceBook.create({
    data: { id: createId(), organizationId, name: "Company price book" },
  });
}

async function writeVersion(
  tx: Prisma.TransactionClient,
  organizationId: string,
  itemId: string,
  draft: VersionDraft,
) {
  const versionId = createId();
  await tx.priceBookItemVersion.create({
    data: {
      id: versionId,
      organizationId,
      itemId,
      unitCost: draft.unitCost,
      unitPrice: draft.unitPrice,
      unit: draft.unit,
      pricingMethod: pricingMethodDb[draft.method],
      lineType: lineTypeFor(draft.method),
      markupRate: draft.markupRate,
      marginRate: draft.marginRate,
      taxClass: draft.taxClass,
      minimumCharge: draft.minimumCharge,
      optional: draft.optional,
    },
  });
  await tx.priceBookItem.update({
    where: { id: itemId },
    data: { currentVersionId: versionId, archivedAt: null },
  });
  return versionId;
}

async function upsertItem(
  tx: Prisma.TransactionClient,
  organizationId: string,
  bookId: string,
  categoryName: string,
  itemName: string,
  draft: VersionDraft,
  classes: Set<string>,
) {
  if (!classes.has(draft.taxClass)) {
    badRequest(`Tax class “${draft.taxClass}” is not one of this company’s classes.`);
  }
  assertPriceable(draft);
  let category = await tx.priceBookCategory.findFirst({
    where: { organizationId, name: categoryName },
  });
  if (!category) {
    category = await tx.priceBookCategory.create({
      data: {
        id: createId(),
        organizationId,
        priceBookId: bookId,
        name: categoryName,
      },
    });
  } else if (category.archivedAt) {
    category = await tx.priceBookCategory.update({
      where: { id: category.id },
      data: { archivedAt: null },
    });
  }
  const existing = await tx.priceBookItem.findFirst({
    where: { organizationId, categoryId: category.id, name: itemName },
    include: { currentVersion: true },
  });
  if (!existing) {
    const itemId = createId();
    await tx.priceBookItem.create({
      data: {
        id: itemId,
        organizationId,
        priceBookId: bookId,
        categoryId: category.id,
        name: itemName,
      },
    });
    await writeVersion(tx, organizationId, itemId, draft);
    return "created" as const;
  }
  if (existing.currentVersion && sameVersion(existing.currentVersion, draft) && !existing.archivedAt) {
    return "unchanged" as const;
  }
  if (existing.currentVersion && sameVersion(existing.currentVersion, draft)) {
    await tx.priceBookItem.update({
      where: { id: existing.id },
      data: { archivedAt: null },
    });
    return "unchanged" as const;
  }
  await writeVersion(tx, organizationId, existing.id, draft);
  return "versioned" as const;
}

async function addSynonyms(
  tx: Prisma.TransactionClient,
  organizationId: string,
  itemId: string,
  phrases: string[],
) {
  for (const phrase of phrases) {
    const normalized = phrase.trim().toLowerCase();
    if (!normalized) continue;
    const taken = await tx.priceBookSynonym.findFirst({
      where: { organizationId, phrase: normalized },
    });
    if (taken && taken.itemId !== itemId) {
      badRequest(`“${normalized}” already points at another price-book item.`);
    }
    if (!taken) {
      await tx.priceBookSynonym.create({
        data: { id: createId(), organizationId, itemId, phrase: normalized },
      });
    }
  }
}

export type PriceBookItemView = {
  id: string;
  category: string;
  name: string;
  unit: string;
  unitPrice: string | null;
  method: PricingMethod | null;
  taxClass: string | null;
  optional: boolean;
  archived: boolean;
  unitCost?: string | null;
  markupRate?: string | null;
  marginRate?: string | null;
};

export function toPriceBookItemView(
  item: {
    id: string;
    name: string;
    archivedAt: Date | null;
    category: { name: string };
    currentVersion: StoredVersion | null;
  },
  viewFinancials: boolean,
  currencyCode = "USD",
): PriceBookItemView {
  const version = item.currentVersion;
  const base: PriceBookItemView = {
    id: item.id,
    category: item.category.name,
    name: item.name,
    unit: version?.unit ?? "",
    unitPrice: version ? formatMoney(version.unitPrice.toString(), currencyCode) : null,
    method: version ? (engineMethod[version.pricingMethod] ?? null) : null,
    taxClass: version?.taxClass ?? null,
    optional: version?.optional ?? false,
    archived: item.archivedAt !== null,
  };
  if (!viewFinancials) {
    return base;
  }
  return {
    ...base,
    unitCost: version ? formatMoney(version.unitCost.toString(), currencyCode) : null,
    markupRate: text(version?.markupRate ?? null),
    marginRate: text(version?.marginRate ?? null),
  };
}

export type PriceBookView = {
  canManage: boolean;
  viewFinancials: boolean;
  items: PriceBookItemView[];
  taxRules: { taxClass: string; rate: string }[];
  synonyms: { phrase: string; itemId: string }[];
};

export async function getPriceBook(actor: Actor): Promise<PriceBookView> {
  assertRead(actor);
  const viewFinancials = roleHasPermission(actor.role, "estimate:view_financials");
  const db = getDb();
  const settings = await db.organizationSettings.findFirst({
    where: { organizationId: actor.organizationId },
  });
  const currencyCode = settings?.currencyCode ?? "USD";
  const book = await db.priceBook.findFirst({
    where: { organizationId: actor.organizationId },
    include: {
      categories: { orderBy: { name: "asc" } },
      items: {
        where: { archivedAt: null },
        include: { category: true, currentVersion: true, synonyms: true },
        orderBy: { name: "asc" },
      },
    },
  });
  const rules = await db.estimateTaxRule.findMany({
    where: { organizationId: actor.organizationId },
    orderBy: { taxClass: "asc" },
  });
  return {
    canManage: roleHasPermission(actor.role, "price_book:manage"),
    viewFinancials,
    items: (book?.items ?? []).map((item) => toPriceBookItemView(item, viewFinancials, currencyCode)),
    taxRules: rules.map((rule) => ({ taxClass: rule.taxClass, rate: rule.rate.toString() })),
    synonyms: (book?.items ?? []).flatMap((item) =>
      item.synonyms.map((synonym) => ({ phrase: synonym.phrase, itemId: item.id })),
    ),
  };
}

export async function savePriceBookItem(actor: Actor, input: PriceBookItemInput) {
  assertManage(actor);
  const db = getDb();
  await db.$transaction(async (tx) => {
    const book = await ensureBook(tx, actor.organizationId);
    const classes = await knownClasses(tx, actor.organizationId);
    await upsertItem(tx, actor.organizationId, book.id, input.category, input.name, input, classes);
  });
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "price_book.item",
    resourceType: "price_book",
    resourceId: actor.organizationId,
  });
}

export async function archivePriceBookItem(actor: Actor, itemId: string) {
  assertManage(actor);
  const item = await getDb().priceBookItem.findFirst({
    where: { id: itemId, organizationId: actor.organizationId },
  });
  if (!item) {
    notFound();
  }
  await getDb().priceBookItem.update({
    where: { id: item.id },
    data: { archivedAt: new Date() },
  });
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "price_book.archive",
    resourceType: "price_book_item",
    resourceId: item.id,
  });
}

export async function previewPriceBookCsv(actor: Actor, csv: string) {
  assertManage(actor);
  const parsed = parsePriceBookCsv(csv);
  const classes = await knownClasses(getDb(), actor.organizationId);
  const errors = [...parsed.errors];
  const seen = new Set<string>();
  for (const row of parsed.rows) {
    const key = `${row.category.toLowerCase()}::${row.name.toLowerCase()}`;
    if (seen.has(key)) {
      errors.push({ line: row.line, message: "That category and name is repeated in the file." });
    }
    seen.add(key);
    if (!classes.has(row.taxClass)) {
      errors.push({ line: row.line, message: `Tax class “${row.taxClass}” is not one of this company’s classes.` });
    }
  }
  return {
    labeledSample: "This preview is the company’s file. It is not a market price list.",
    rows: parsed.rows,
    errors,
  };
}

export async function commitPriceBookCsv(actor: Actor, csv: string) {
  assertManage(actor);
  const preview = await previewPriceBookCsv(actor, csv);
  if (preview.errors.length > 0) {
    badRequest(preview.errors[0]?.message ?? "The file has errors.");
  }
  const counts = { created: 0, versioned: 0, unchanged: 0 };
  await getDb().$transaction(async (tx) => {
    const book = await ensureBook(tx, actor.organizationId);
    const classes = await knownClasses(tx, actor.organizationId);
    for (const row of preview.rows) {
      const outcome = await upsertItem(
        tx,
        actor.organizationId,
        book.id,
        row.category,
        row.name,
        {
          unitCost: row.unitCost,
          unitPrice: row.unitPrice,
          unit: row.unit,
          method: row.method,
          markupRate: row.markupRate,
          marginRate: row.marginRate,
          taxClass: row.taxClass,
          minimumCharge: null,
          optional: false,
        },
        classes,
      );
      counts[outcome] += 1;
      const item = await tx.priceBookItem.findFirst({
        where: { organizationId: actor.organizationId, name: row.name, category: { name: row.category } },
      });
      if (item) {
        await addSynonyms(tx, actor.organizationId, item.id, row.synonyms);
      }
    }
  });
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "price_book.commit",
    resourceType: "price_book",
    resourceId: actor.organizationId,
  });
  return counts;
}

export async function recordPriceFeedback(actor: Actor, itemId: string, phrase: string) {
  if (!roleHasPermission(actor.role, "estimate:edit")) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to do that." });
  }
  const normalized = phrase.trim().toLowerCase();
  const db = getDb();
  const item = await db.priceBookItem.findFirst({
    where: { id: itemId, organizationId: actor.organizationId, archivedAt: null },
  });
  if (!item) {
    notFound();
  }
  await db.$transaction(async (tx) => {
    const synonym = await tx.priceBookSynonym.findFirst({
      where: { organizationId: actor.organizationId, phrase: normalized },
    });
    if (synonym) {
      await tx.priceBookSynonym.update({
        where: { id: synonym.id },
        data: { itemId: item.id },
      });
    } else {
      await tx.priceBookSynonym.create({
        data: { id: createId(), organizationId: actor.organizationId, itemId: item.id, phrase: normalized },
      });
    }
    const feedback = await tx.pricingFeedback.findFirst({
      where: { organizationId: actor.organizationId, phrase: normalized },
    });
    if (!feedback) {
      await tx.pricingFeedback.create({
        data: { id: createId(), organizationId: actor.organizationId, itemId: item.id, phrase: normalized },
      });
    }
  });
}

export async function saveTaxRule(actor: Actor, taxClass: string, rate: string) {
  assertManage(actor);
  try {
    priceLine(
      {
        id: "tax",
        quantity: "1",
        unitCost: "0",
        unitPrice: "0",
        method: "fixed",
        markupRate: null,
        marginRate: null,
        discountKind: null,
        discountValue: null,
        minimumCharge: null,
        taxRate: rate,
        optional: false,
        selected: true,
      },
      2,
    );
  } catch (error) {
    if (error instanceof EstimateMathError) {
      badRequest(error.message);
    }
    throw error;
  }
  const db = getDb();
  const existing = await db.estimateTaxRule.findFirst({
    where: { organizationId: actor.organizationId, taxClass },
  });
  if (existing) {
    await db.estimateTaxRule.update({ where: { id: existing.id }, data: { rate } });
    return;
  }
  await db.estimateTaxRule.create({
    data: { id: createId(), organizationId: actor.organizationId, taxClass, rate },
  });
}

export async function companyMatchLists(organizationId: string) {
  const db = getDb();
  const items = await db.priceBookItem.findMany({
    where: { organizationId, archivedAt: null },
    select: { id: true, name: true },
  });
  const synonyms = await db.priceBookSynonym.findMany({
    where: { organizationId },
    select: { phrase: true, itemId: true },
  });
  const history = await db.pricingFeedback.findMany({
    where: { organizationId },
    select: { phrase: true, itemId: true },
  });
  return { items, synonyms, history };
}

export function matchCompanyItem(input: {
  query: string;
  selectedItemId: string | null;
  items: { id: string; name: string }[];
  synonyms: { phrase: string; itemId: string }[];
  history: { phrase: string; itemId: string }[];
  embeddingItemId: string | null;
}) {
  return matchPriceBook(input);
}
