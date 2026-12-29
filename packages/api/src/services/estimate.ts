import { createHash } from "node:crypto";
import { roleHasPermission } from "@scopesnap/auth";
import {
  getDb,
  Prisma,
  type EstimateLineType,
  type PricingMethod as DbPricingMethod,
} from "@scopesnap/db";
import { createId } from "@scopesnap/domain";
import {
  EstimateMathError,
  currencyScale,
  formatMoney,
  moneyEqual,
  priceEstimate,
  type PricingMethod,
} from "@scopesnap/estimating";
import { dimensionsForProject } from "./room-dimensions";
import type { EstimateView } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import { companyMatchLists, matchCompanyItem } from "./price-book";
import { deletedEvidenceCite } from "./evidence-revision";
import { errorName, logPipeline } from "./pipeline-log";
import { badRequest, notFound, writeAudit, type Actor } from "./records";
import {
  finishTierFromDb,
  finishTierToDb,
  formatPropertyAddress,
  readStoredRates,
  regionalUnitPrice,
  resolveRateLocation,
} from "./regional-rates";

export const estimateDraftTaskId = "estimate.draft";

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

type Money = { toString(): string };

type PresentedLine = NonNullable<EstimateView["version"]>["lines"][number];

type LineRow = {
  id: string;
  sectionId: string;
  scopeItemId: string | null;
  priceBookItemId: string | null;
  priceBookItemVersionId: string | null;
  productName: string;
  description: string;
  quantity: Money | null;
  unit: string;
  unitCost: Money | null;
  unitPrice: Money | null;
  pricingMethod: string | null;
  markupRate: Money | null;
  marginRate: Money | null;
  taxClass: string;
  taxRate: Money;
  minimumCharge: Money | null;
  discountKind: string | null;
  discountValue: Money | null;
  optional: boolean;
  selected: boolean;
  extendedCost: Money | null;
  customerAmount: Money | null;
  taxAmount: Money | null;
  requiresReview: boolean;
  unapproved: boolean;
  rateSource: "PRICE_BOOK" | "REGIONAL" | "MANUAL" | "UNPRICED";
};

function assertEdit(actor: Actor) {
  if (!roleHasPermission(actor.role, "estimate:edit")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to do that.",
    });
  }
}

function text(value: Money | null): string | null {
  return value === null ? null : value.toString();
}

function hashScope(
  rows: {
    id: string;
    title: string;
    quantity: string;
    unit: string;
    reviewState: string;
    evidenceRemoved: boolean;
  }[],
  ratesKey: string,
) {
  const body = rows
    .map(
      (row) =>
        `${row.id}|${row.title}|${row.quantity}|${row.unit}|${row.reviewState}|${row.evidenceRemoved}`,
    )
    .sort()
    .join("\n");
  return createHash("sha256").update(`${body}\n${ratesKey}`).digest("hex");
}

const rateSourceView = {
  PRICE_BOOK: "price_book",
  REGIONAL: "regional",
  MANUAL: "manual",
  UNPRICED: "unpriced",
} as const;

export function toEstimateView(
  input: {
    projectId: string;
    currencyCode: string;
    versions: {
      id: string;
      number: number;
      status: "DRAFT" | "SAVED";
      subtotal: Money;
      tax: Money;
      total: Money;
    }[];
    customerName: string;
    propertyAddress: string;
    companyName: string;
    companyPhone: string | null;
    companyEmail: string | null;
    companyWebsite: string | null;
    needsLocation: boolean;
    version: {
      id: string;
      number: number;
      status: "DRAFT" | "SAVED";
      createdAt: Date;
      finishTier: "STANDARD" | "HIGH_END";
      rateLocality: string | null;
      subtotal: Money;
      tax: Money;
      total: Money;
      sections: {
        id: string;
        name: string;
        areaId?: string | null;
        dimensionNote?: string | null;
        dimensionsEstimated?: boolean;
        length?: string | null;
        width?: string | null;
        height?: string | null;
        unit?: string | null;
      }[];
      lines: LineRow[];
      adjustments: { id: string; label: string; kind: string; value: Money }[];
    } | null;
  },
  viewFinancials: boolean,
): EstimateView {
  const currency = input.currencyCode;
  const presentLine = (line: LineRow): PresentedLine => {
    const base = {
      id: line.id,
      sectionId: line.sectionId,
      productName: line.productName || line.description,
      description: line.description,
      quantity: line.quantity === null ? null : line.quantity.toString(),
      unit: line.unit,
      unitPrice:
        text(line.unitPrice) === null
          ? null
          : formatMoney(line.unitPrice!.toString(), currency),
      customerAmount:
        line.customerAmount === null
          ? null
          : formatMoney(line.customerAmount.toString(), currency),
      taxAmount:
        line.taxAmount === null ? null : formatMoney(line.taxAmount.toString(), currency),
      taxClass: line.taxClass,
      optional: line.optional,
      selected: line.selected,
      requiresReview: line.requiresReview,
      unapproved: line.unapproved,
      rateSource: rateSourceView[line.rateSource],
      priceBookItemId: line.priceBookItemId,
    };
    if (!viewFinancials) {
      return base;
    }
    return {
      ...base,
      unitCost: text(line.unitCost) === null ? null : line.unitCost!.toString(),
      markupRate: text(line.markupRate),
      marginRate: text(line.marginRate),
      extendedCost: text(line.extendedCost),
    };
  };
  return {
    projectId: input.projectId,
    canEdit: true,
    canViewFinancials: viewFinancials,
    currencyCode: currency,
    customerName: input.customerName,
    propertyAddress: input.propertyAddress,
    companyName: input.companyName,
    companyPhone: input.companyPhone,
    companyEmail: input.companyEmail,
    companyWebsite: input.companyWebsite,
    needsLocation: input.needsLocation,
    versions: input.versions.map((version) => ({
      id: version.id,
      number: version.number,
      status: version.status,
      subtotal: formatMoney(version.subtotal.toString(), currency),
      tax: formatMoney(version.tax.toString(), currency),
      total: formatMoney(version.total.toString(), currency),
    })),
    version: input.version
      ? {
          id: input.version.id,
          number: input.version.number,
          status: input.version.status,
          createdAt: input.version.createdAt.toISOString(),
          finishTier: finishTierFromDb(input.version.finishTier),
          rateLocality: input.version.rateLocality,
          subtotal: formatMoney(input.version.subtotal.toString(), currency),
          tax: formatMoney(input.version.tax.toString(), currency),
          total: formatMoney(input.version.total.toString(), currency),
          sections: input.version.sections.map((section) => ({
            id: section.id,
            name: section.name,
            areaId: section.areaId ?? null,
            dimensionNote: section.dimensionNote ?? null,
            dimensionsEstimated: section.dimensionsEstimated ?? false,
            length: section.length ?? null,
            width: section.width ?? null,
            height: section.height ?? null,
            unit: section.unit ?? null,
          })),
          lines: input.version.lines.map((line) => presentLine(line)),
          adjustments: input.version.adjustments.map((adjustment) => ({
            id: adjustment.id,
            label: adjustment.label,
            kind: adjustment.kind === "PERCENT" ? "percent" : "fixed",
            value: adjustment.value.toString(),
          })),
        }
      : null,
  };
}

const versionInclude = {
  sections: { orderBy: { sortOrder: "asc" as const } },
  lines: { orderBy: { sortOrder: "asc" as const } },
  adjustments: true,
} satisfies Prisma.EstimateVersionInclude;

async function lockEstimateProject(
  tx: Prisma.TransactionClient,
  organizationId: string,
  projectId: string,
) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Project"
    WHERE "id" = ${projectId}::uuid AND "organizationId" = ${organizationId}::uuid
    FOR NO KEY UPDATE
  `;
  if (rows.length === 0) notFound();
}

const draftEvidenceInclude = {
  scope: {
    select: {
      walkthrough: {
        select: { evidenceRevision: true, processedEvidenceRevision: true },
      },
    },
  },
  evidenceLinks: { where: deletedEvidenceCite, select: { id: true } },
  promotedFrom: {
    select: { evidenceLinks: { where: deletedEvidenceCite, select: { id: true } } },
  },
} satisfies Prisma.ScopeItemInclude;

function isAffected(item: {
  evidenceLinks: readonly unknown[];
  promotedFrom: { evidenceLinks: readonly unknown[] } | null;
}) {
  return (
    item.evidenceLinks.length > 0 || (item.promotedFrom?.evidenceLinks.length ?? 0) > 0
  );
}

function isCurrentSuggestion(item: {
  scope: { walkthrough: { evidenceRevision: number; processedEvidenceRevision: number } };
}) {
  return (
    item.scope.walkthrough.evidenceRevision ===
    item.scope.walkthrough.processedEvidenceRevision
  );
}

async function loadEstimate(organizationId: string, projectId: string) {
  return getDb().estimate.findFirst({
    where: { organizationId, projectId },
    include: {
      versions: { orderBy: { number: "desc" }, include: versionInclude },
    },
  });
}

export async function getEstimate(
  actor: Actor,
  projectId: string,
  versionId?: string,
): Promise<EstimateView> {
  assertEdit(actor);
  const project = await getDb().project.findFirst({
    where: { id: projectId, organizationId: actor.organizationId },
    include: { customer: true, property: true },
  });
  if (!project) {
    notFound();
  }
  const estimate = await loadEstimate(actor.organizationId, projectId);
  const [settings, branding] = await Promise.all([
    getDb().organizationSettings.findFirst({
      where: { organizationId: actor.organizationId },
    }),
    getDb().organizationBranding.findFirst({
      where: { organizationId: actor.organizationId },
    }),
  ]);
  const currencyCode = settings?.currencyCode ?? "USD";
  const viewFinancials = roleHasPermission(actor.role, "estimate:view_financials");
  const location = resolveRateLocation(project.property, settings);
  const header = {
    customerName: project.customer.displayName,
    propertyAddress: formatPropertyAddress(project.property),
    companyName: branding?.legalName ?? "",
    companyPhone: branding?.phone ?? null,
    companyEmail: branding?.email ?? null,
    companyWebsite: branding?.website ?? null,
    needsLocation: location === null,
  };
  if (!estimate) {
    return {
      projectId,
      canEdit: true,
      canViewFinancials: viewFinancials,
      currencyCode,
      ...header,
      versions: [],
      version: null,
    };
  }
  const current =
    (versionId
      ? estimate.versions.find((version) => version.id === versionId)
      : (estimate.versions.find((version) => version.status === "DRAFT") ??
        estimate.versions[0])) ?? null;
  if (versionId && !current) {
    notFound();
  }
  const draftSources =
    current?.status === "DRAFT"
      ? current.lines.flatMap((line) => (line.scopeItemId ? [line.scopeItemId] : []))
      : [];
  const sources =
    draftSources.length === 0
      ? []
      : await getDb().scopeItem.findMany({
          where: {
            id: { in: draftSources },
            organizationId: actor.organizationId,
            scope: { walkthrough: { projectId } },
          },
          include: draftEvidenceInclude,
        });
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const roomDimensions = await dimensionsForProject(actor.organizationId, projectId);
  const backfilledAreas =
    current?.status === "DRAFT"
      ? await backfillDraftSectionAreas(actor.organizationId, projectId, current.id)
      : new Map<string, string>();
  const presented =
    current?.status === "DRAFT"
      ? {
          ...current,
          lines: current.lines.flatMap((line) => {
            if (!line.scopeItemId) return [line];
            const source = sourceById.get(line.scopeItemId);
            if (
              !line.contractorEdited &&
              line.scopeItemId &&
              (!source || (source.reviewState === "SUGGESTED" && !isCurrentSuggestion(source)))
            ) {
              return [];
            }
            return [
              {
                ...line,
                requiresReview:
                  line.requiresReview || (source ? isAffected(source) : false),
              },
            ];
          }),
        }
      : current;
  const versionWithDimensions = presented
    ? {
        ...presented,
        sections: presented.sections.map((section) => {
          const areaId = section.areaId ?? backfilledAreas.get(section.id) ?? null;
          const dimension = areaId ? roomDimensions.get(areaId) : undefined;
          return {
            ...section,
            areaId,
            dimensionNote: dimension?.dimensionNote ?? null,
            dimensionsEstimated: dimension?.dimensionsEstimated ?? false,
            length: dimension?.length ?? null,
            width: dimension?.width ?? null,
            height: dimension?.height ?? null,
            unit: dimension?.unit ?? null,
          };
        }),
      }
    : presented;
  const view = toEstimateView(
    {
      projectId,
      currencyCode,
      ...header,
      versions: estimate.versions,
      version: versionWithDimensions,
    },
    viewFinancials,
  );
  return { ...view, canEdit: true };
}

async function currencyOf(tx: Prisma.TransactionClient, organizationId: string) {
  const settings = await tx.organizationSettings.findFirst({ where: { organizationId } });
  const currencyCode = settings?.currencyCode ?? "USD";
  try {
    return { currencyCode, scale: currencyScale(currencyCode) };
  } catch (error) {
    if (error instanceof EstimateMathError) {
      badRequest(error.message);
    }
    throw error;
  }
}

async function taxRate(
  tx: Prisma.TransactionClient,
  organizationId: string,
  taxClass: string,
) {
  const rule = await tx.estimateTaxRule.findFirst({
    where: { organizationId, taxClass },
  });
  if (rule) {
    return rule.rate.toString();
  }
  return "0";
}

async function reprice(
  tx: Prisma.TransactionClient,
  organizationId: string,
  versionId: string,
) {
  const { currencyCode, scale } = await currencyOf(tx, organizationId);
  const lines = await tx.estimateLineItem.findMany({
    where: { organizationId, versionId },
  });
  const adjustments = await tx.estimateAdjustment.findMany({
    where: { organizationId, versionId },
  });
  const priced = lines.filter(
    (line) =>
      line.quantity !== null &&
      line.pricingMethod !== null &&
      (line.unitCost !== null || line.unitPrice !== null),
  );
  let result: ReturnType<typeof priceEstimate>;
  try {
    result = priceEstimate({
      currencyScale: scale,
      adjustments: adjustments.map((adjustment) => ({
        kind: adjustment.kind === "PERCENT" ? "percent" : "fixed",
        value: adjustment.value.toString(),
      })),
      lines: priced.flatMap((line) => {
        const method = engineMethod[line.pricingMethod ?? ""];
        if (!method) {
          badRequest("That pricing method is not supported.");
        }
        if (line.quantity === null) {
          return [];
        }
        return [{
          id: line.id,
          quantity: line.quantity.toString(),
          unitCost: line.unitCost?.toString() ?? "0",
          unitPrice: line.unitPrice?.toString() ?? null,
          method,
          markupRate: text(line.markupRate),
          marginRate: text(line.marginRate),
          discountKind:
            line.discountKind === "PERCENT"
              ? "percent"
              : line.discountKind === "FIXED"
                ? "fixed"
                : null,
          discountValue: text(line.discountValue),
          minimumCharge: text(line.minimumCharge),
          taxRate: line.taxRate.toString(),
          optional: line.optional,
          selected: line.selected,
          unapproved: line.unapproved,
        }];
      }),
    });
  } catch (error) {
    if (error instanceof EstimateMathError) {
      badRequest(error.message);
    }
    throw error;
  }
  const byId = new Map(result.lines.map((line) => [line.id, line]));
  for (const line of lines) {
    const computed = byId.get(line.id);
    if (!computed) {
      await tx.estimateLineItem.update({
        where: { id: line.id },
        data: {
          extendedCost: null,
          customerAmount: null,
          taxAmount: null,
          requiresReview: true,
        },
      });
      continue;
    }
    await tx.estimateLineItem.update({
      where: { id: line.id },
      data: {
        extendedCost: computed.extendedCost,
        customerAmount: computed.customerAmount,
        taxAmount: computed.taxAmount,
      },
    });
  }
  const zero = formatMoney("0", currencyCode);
  await tx.estimateVersion.update({
    where: { id: versionId },
    data: {
      currencyCode,
      subtotal: result.lines.length === 0 ? zero : result.subtotal,
      tax: result.lines.length === 0 ? zero : result.tax,
      total: result.lines.length === 0 ? zero : result.total,
    },
  });
}

async function ensureDraft(
  tx: Prisma.TransactionClient,
  organizationId: string,
  projectId: string,
) {
  const { currencyCode } = await currencyOf(tx, organizationId);
  let estimate = await tx.estimate.findFirst({ where: { organizationId, projectId } });
  if (!estimate) {
    estimate = await tx.estimate.create({
      data: { id: createId(), organizationId, projectId },
    });
  }
  const draft = await tx.estimateVersion.findFirst({
    where: { organizationId, estimateId: estimate.id, status: "DRAFT" },
  });
  if (draft) {
    return { estimate, draft };
  }
  const latest = await tx.estimateVersion.findFirst({
    where: { estimateId: estimate.id },
    orderBy: { number: "desc" },
  });
  const created = await tx.estimateVersion.create({
    data: {
      id: createId(),
      organizationId,
      estimateId: estimate.id,
      number: (latest?.number ?? 0) + 1,
      status: "DRAFT",
      currencyCode,
      subtotal: "0",
      tax: "0",
      total: "0",
    },
  });
  return { estimate, draft: created };
}

async function backfillDraftSectionAreas(
  organizationId: string,
  projectId: string,
  versionId: string,
): Promise<Map<string, string>> {
  const db = getDb();
  const missing = await db.estimateSection.findMany({
    where: { organizationId, versionId, areaId: null },
    select: { id: true, name: true },
  });
  const filled = new Map<string, string>();
  if (missing.length === 0) {
    return filled;
  }
  const scopeSections = await db.scopeSection.findMany({
    where: {
      organizationId,
      areaId: { not: null },
      scope: { walkthrough: { projectId, organizationId } },
    },
    select: { name: true, areaId: true },
  });
  const areaByName = new Map<string, string>();
  for (const row of scopeSections) {
    if (row.areaId && !areaByName.has(row.name)) {
      areaByName.set(row.name, row.areaId);
    }
  }
  for (const section of missing) {
    const areaId = areaByName.get(section.name);
    if (!areaId) {
      continue;
    }
    await db.estimateSection.update({
      where: { id: section.id },
      data: { areaId },
    });
    filled.set(section.id, areaId);
  }
  return filled;
}

async function sectionFor(
  tx: Prisma.TransactionClient,
  organizationId: string,
  versionId: string,
  name: string,
  sortOrder: number,
  areaId: string | null,
) {
  const existing = await tx.estimateSection.findFirst({
    where: { organizationId, versionId, name },
  });
  if (existing) {
    if (!existing.areaId && areaId) {
      return tx.estimateSection.update({
        where: { id: existing.id },
        data: { areaId },
      });
    }
    return existing;
  }
  return tx.estimateSection.create({
    data: { id: createId(), organizationId, versionId, name, sortOrder, areaId },
  });
}

type Snapshot = {
  priceBookItemId: string | null;
  priceBookItemVersionId: string | null;
  unitCost: string | null;
  unitPrice: string | null;
  unit: string;
  pricingMethod: DbPricingMethod | null;
  lineType: EstimateLineType;
  markupRate: string | null;
  marginRate: string | null;
  taxClass: string;
  taxRate: string;
  minimumCharge: string | null;
  optional: boolean;
  selected: boolean;
  requiresReview: boolean;
  rateSource: "PRICE_BOOK" | "REGIONAL" | "MANUAL" | "UNPRICED";
};

async function snapshotForItem(
  tx: Prisma.TransactionClient,
  organizationId: string,
  itemId: string | null,
  unverified: boolean,
): Promise<Snapshot> {
  if (!itemId) {
    return {
      priceBookItemId: null,
      priceBookItemVersionId: null,
      unitCost: null,
      unitPrice: null,
      unit: "ea",
      pricingMethod: null,
      lineType: "CUSTOM" as const,
      markupRate: null,
      marginRate: null,
      taxClass: "standard",
      taxRate: "0",
      minimumCharge: null,
      optional: false,
      selected: true,
      requiresReview: true,
      rateSource: "UNPRICED",
    };
  }
  const item = await tx.priceBookItem.findFirst({
    where: { id: itemId, organizationId, archivedAt: null },
    include: { currentVersion: true },
  });
  const version = item?.currentVersion;
  if (!item || !version) {
    return snapshotForItem(tx, organizationId, null, true);
  }
  return {
    priceBookItemId: item.id,
    priceBookItemVersionId: version.id,
    unitCost: version.unitCost.toString(),
    unitPrice: version.unitPrice.toString(),
    unit: version.unit,
    pricingMethod: version.pricingMethod,
    lineType: version.lineType,
    markupRate: text(version.markupRate),
    marginRate: text(version.marginRate),
    taxClass: version.taxClass,
    taxRate: await taxRate(tx, organizationId, version.taxClass),
    minimumCharge: text(version.minimumCharge),
    optional: unverified ? false : version.optional,
    selected: true,
    requiresReview: unverified,
    rateSource: unverified ? "UNPRICED" : "PRICE_BOOK",
  };
}

function regionalSnapshot(
  unit: string,
  unitPrice: string,
  tax: string,
): Snapshot {
  return {
    priceBookItemId: null,
    priceBookItemVersionId: null,
    unitCost: "0",
    unitPrice,
    unit,
    pricingMethod: "UNIT",
    lineType: "CUSTOM",
    markupRate: null,
    marginRate: null,
    taxClass: "standard",
    taxRate: tax,
    minimumCharge: null,
    optional: false,
    selected: true,
    requiresReview: true,
    rateSource: "REGIONAL",
  };
}

export async function buildEstimateDraft(
  input: {
    organizationId: string;
    projectId: string;
    actorUserId: string | null;
    embeddings?: { phrase: string; itemId: string }[];
    preserveReviewedLines?: boolean;
  },
  transaction?: Prisma.TransactionClient,
) {
  const db = getDb();
  logPipeline("estimate.draft.start", {
    organizationId: input.organizationId,
    projectId: input.projectId,
  });
  const persist = async (tx: Prisma.TransactionClient) => {
    // Saving takes this same lock, so the draft cannot become SAVED mid-rebuild.
    await lockEstimateProject(tx, input.organizationId, input.projectId);
    const approved = (
      await tx.scopeItem.findMany({
        where: {
          organizationId: input.organizationId,
          reviewState: { in: ["SUGGESTED", "APPROVED", "EDITED"] },
          scope: {
            walkthrough: {
              projectId: input.projectId,
              organizationId: input.organizationId,
            },
          },
        },
        include: { section: true, ...draftEvidenceInclude },
        orderBy: { createdAt: "asc" },
      })
    ).filter((item) => item.reviewState !== "SUGGESTED" || isCurrentSuggestion(item));
    const suggestedCount = approved.filter(
      (item) => item.reviewState === "SUGGESTED",
    ).length;
    const approvedCount = approved.length - suggestedCount;
    const scopes = await tx.scope.findMany({
      where: {
        organizationId: input.organizationId,
        walkthrough: { projectId: input.projectId, organizationId: input.organizationId },
      },
    });
    const dimensions = await tx.roomDimension.findMany({
      where: {
        organizationId: input.organizationId,
        walkthrough: { projectId: input.projectId, organizationId: input.organizationId },
      },
      orderBy: { areaId: "asc" },
    });
    const storedRates = scopes
      .map((scope) => readStoredRates(scope.regionalRates))
      .filter((rates): rates is NonNullable<typeof rates> => rates !== null);
    const mergedRates = storedRates.reduce<NonNullable<(typeof storedRates)[number]> | null>(
      (current, rates) =>
        current
          ? { ...rates, items: [...current.items, ...rates.items] }
          : rates,
      null,
    );
    const project = await tx.project.findFirst({
      where: { id: input.projectId, organizationId: input.organizationId },
      include: { property: true },
    });
    const settings = await tx.organizationSettings.findFirst({
      where: { organizationId: input.organizationId },
    });
    const location = resolveRateLocation(project?.property ?? null, settings);
    const { draft } = await ensureDraft(tx, input.organizationId, input.projectId);
    const finishTier = finishTierFromDb(
      draft.sourceHash === null && scopes[0]?.finishTier
        ? scopes[0].finishTier
        : draft.finishTier,
    );
    const sourceHash = hashScope(
      approved.map((item) => ({
        id: item.id,
        title: item.title,
        quantity: item.quantity?.toString() ?? "",
        unit: item.unit ?? "",
        reviewState: item.reviewState,
        evidenceRemoved: isAffected(item),
      })),
      JSON.stringify({
        finishTier,
        locality: location?.locality ?? null,
        rates: mergedRates,
        includeGenerated: true,
        dimensions: dimensions.map((row) => ({
          areaId: row.areaId,
          length: row.length.toString(),
          width: row.width.toString(),
          height: row.height?.toString() ?? null,
          unit: row.unit,
        })),
      }),
    );
    const lists = await companyMatchLists(input.organizationId);
    if (draft.sourceHash === sourceHash) {
      logPipeline("estimate.draft.skip", {
        organizationId: input.organizationId,
        projectId: input.projectId,
        reason: "same_source_hash",
        suggestedCount,
        approvedCount,
        unapprovedCount: suggestedCount,
      });
      return;
    }
    const existing = await tx.estimateLineItem.findMany({
      where: {
        organizationId: input.organizationId,
        versionId: draft.id,
        scopeItemId: { not: null },
      },
    });
    const kept = new Map(existing.map((line) => [line.scopeItemId, line]));
    const sourceIds = new Set(approved.map((item) => item.id));
    await tx.estimateLineItem.deleteMany({
      where: {
        organizationId: input.organizationId,
        versionId: draft.id,
        scopeItemId: { not: null, notIn: [...sourceIds] },
      },
    });
    let sort = 0;
    for (const item of approved) {
      const prior = item.id ? kept.get(item.id) : undefined;
      if (prior?.contractorEdited) {
        await tx.estimateLineItem.update({
          where: { id: prior.id },
          data: {
            requiresReview: prior.requiresReview || isAffected(item),
            sortOrder: sort++,
          },
        });
        continue;
      }
      const embedding = input.embeddings?.find(
        (row) => row.phrase.trim().toLowerCase() === item.title.trim().toLowerCase(),
      );
      const match = matchCompanyItem({
        query: item.title,
        selectedItemId: prior?.priceBookItemId ?? null,
        items: lists.items,
        synonyms: lists.synonyms,
        history: lists.history,
        embeddingItemId: embedding?.itemId ?? null,
      });
      const unverified = match.kind === "suggestion";
      const itemId = match.kind === "unpriced" ? null : match.itemId;
      if (unverified && itemId) {
        const already = await tx.pricingSuggestion.findFirst({
          where: {
            organizationId: input.organizationId,
            phrase: item.title,
            itemId,
            status: "UNVERIFIED",
          },
        });
        if (!already) {
          await tx.pricingSuggestion.create({
            data: {
              id: createId(),
              organizationId: input.organizationId,
              itemId,
              phrase: item.title,
              status: "UNVERIFIED",
            },
          });
        }
      }
      const section = await sectionFor(
        tx,
        input.organizationId,
        draft.id,
        item.section.name,
        item.section.sortOrder,
        item.section.areaId,
      );
      const priorSnapshot: Snapshot | null = prior?.priceBookItemVersionId
        ? {
            priceBookItemId: prior.priceBookItemId,
            priceBookItemVersionId: prior.priceBookItemVersionId,
            unitCost: text(prior.unitCost),
            unitPrice: text(prior.unitPrice),
            unit: prior.unit,
            pricingMethod: prior.pricingMethod,
            lineType: prior.lineType,
            markupRate: text(prior.markupRate),
            marginRate: text(prior.marginRate),
            taxClass: prior.taxClass,
            taxRate: prior.taxRate.toString(),
            minimumCharge: text(prior.minimumCharge),
            optional: prior.optional,
            selected: prior.selected,
            requiresReview: prior.requiresReview,
            rateSource: prior.rateSource,
          }
        : null;
      const bookSnapshot =
        priorSnapshot ??
        (await snapshotForItem(
          tx,
          input.organizationId,
          match.kind === "unpriced" || unverified ? null : itemId,
          unverified,
        ));
      const regional = regionalUnitPrice(mergedRates, item.id, finishTier);
      const snapshot =
        bookSnapshot.rateSource === "PRICE_BOOK"
          ? bookSnapshot
          : regional
            ? regionalSnapshot(
                item.unit ?? regional.unit,
                regional.unitPrice,
                await taxRate(tx, input.organizationId, "standard"),
              )
            : bookSnapshot;
      const bookName =
        snapshot.priceBookItemId === null
          ? item.title
          : (lists.items.find((row) => row.id === snapshot.priceBookItemId)?.name ??
            item.title);
      const quantity = item.quantity?.toString() ?? null;
      const lineData = {
        sectionId: section.id,
        productName: bookName,
        description: item.detail.trim() || item.title,
        quantity,
        ...snapshot,
        unit: item.unit ?? snapshot.unit,
        requiresReview:
          snapshot.requiresReview ||
          isAffected(item) ||
          item.quantity === null ||
          item.quantityOrigin === "MISSING" ||
          item.quantityOrigin === "ESTIMATED",
        unapproved: false,
        sortOrder: sort,
      };
      if (prior) {
        await tx.estimateLineItem.update({
          where: { id: prior.id },
          data: lineData,
        });
      } else {
        await tx.estimateLineItem.create({
          data: {
            id: createId(),
            organizationId: input.organizationId,
            versionId: draft.id,
            scopeItemId: item.id,
            ...lineData,
          },
        });
      }
      sort += 1;
    }
    await reprice(tx, input.organizationId, draft.id);
    await tx.estimateVersion.update({
      where: { id: draft.id },
      data: {
        sourceHash,
        finishTier: finishTierToDb(finishTier),
        rateLocality: location?.locality ?? mergedRates?.locality ?? null,
      },
    });
    logPipeline("estimate.draft.succeed", {
      organizationId: input.organizationId,
      projectId: input.projectId,
      suggestedCount,
      approvedCount,
      unapprovedCount: suggestedCount,
      lineCount: approved.length,
    });
  };
  try {
    if (transaction) await persist(transaction);
    else await db.$transaction(persist, { timeout: 30_000 });
  } catch (error) {
    logPipeline(
      "estimate.draft.fail",
      {
        organizationId: input.organizationId,
        projectId: input.projectId,
        errorName: errorName(error),
      },
      "warn",
    );
    throw error;
  }
  if (input.actorUserId) {
    await writeAudit(
      {
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: "estimate.build",
        resourceType: "project",
        resourceId: input.projectId,
      },
      transaction ?? db,
    );
  }
}

async function draftOrReject(organizationId: string, versionId: string) {
  const version = await getDb().estimateVersion.findFirst({
    where: { id: versionId, organizationId },
  });
  if (!version) {
    notFound();
  }
  if (version.status !== "DRAFT") {
    badRequest("A saved version cannot be edited. Refresh prices to open a new draft.");
  }
  return version;
}

export async function saveEstimateVersion(actor: Actor, versionId: string) {
  assertEdit(actor);
  const version = await draftOrReject(actor.organizationId, versionId);
  await getDb().$transaction(async (tx) => {
    const estimate = await tx.estimate.findFirst({
      where: { id: version.estimateId, organizationId: actor.organizationId },
      select: { projectId: true },
    });
    if (!estimate) notFound();
    await lockEstimateProject(tx, actor.organizationId, estimate.projectId);
    const full = await tx.estimateVersion.findFirst({
      where: { id: version.id, organizationId: actor.organizationId },
      include: versionInclude,
    });
    if (!full) {
      notFound();
    }
    if (full.status !== "DRAFT") badRequest("This version has already been saved.");
    await tx.estimateVersion.update({
      where: { id: full.id },
      data: { status: "SAVED" },
    });
    const copyId = createId();
    await tx.estimateVersion.create({
      data: {
        id: copyId,
        organizationId: actor.organizationId,
        estimateId: full.estimateId,
        number: full.number + 1,
        status: "DRAFT",
        currencyCode: full.currencyCode,
        sourceHash: full.sourceHash,
        finishTier: full.finishTier,
        rateLocality: full.rateLocality,
        subtotal: full.subtotal,
        tax: full.tax,
        total: full.total,
      },
    });
    const sectionIds = new Map<string, string>();
    for (const section of full.sections) {
      const id = createId();
      sectionIds.set(section.id, id);
      await tx.estimateSection.create({
        data: {
          id,
          organizationId: actor.organizationId,
          versionId: copyId,
          name: section.name,
          sortOrder: section.sortOrder,
        },
      });
    }
    for (const line of full.lines) {
      await tx.estimateLineItem.create({
        data: {
          id: createId(),
          organizationId: actor.organizationId,
          versionId: copyId,
          sectionId: sectionIds.get(line.sectionId) ?? createId(),
          scopeItemId: line.scopeItemId,
          priceBookItemId: line.priceBookItemId,
          priceBookItemVersionId: line.priceBookItemVersionId,
          productName: line.productName,
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitCost: line.unitCost,
          unitPrice: line.unitPrice,
          pricingMethod: line.pricingMethod,
          lineType: line.lineType,
          markupRate: line.markupRate,
          marginRate: line.marginRate,
          taxClass: line.taxClass,
          taxRate: line.taxRate,
          minimumCharge: line.minimumCharge,
          discountKind: line.discountKind,
          discountValue: line.discountValue,
          optional: line.optional,
          selected: line.selected,
          extendedCost: line.extendedCost,
          customerAmount: line.customerAmount,
          taxAmount: line.taxAmount,
          requiresReview: line.requiresReview,
          unapproved: line.unapproved,
          rateSource: line.rateSource,
          contractorEdited: line.contractorEdited,
          sortOrder: line.sortOrder,
        },
      });
    }
    for (const adjustment of full.adjustments) {
      await tx.estimateAdjustment.create({
        data: {
          id: createId(),
          organizationId: actor.organizationId,
          versionId: copyId,
          label: adjustment.label,
          kind: adjustment.kind,
          value: adjustment.value,
        },
      });
    }
  });
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "estimate.version.save",
    resourceType: "estimate_version",
    resourceId: version.id,
  });
}

export async function refreshEstimatePrices(actor: Actor, versionId: string) {
  assertEdit(actor);
  const version = await getDb().estimateVersion.findFirst({
    where: { id: versionId, organizationId: actor.organizationId },
    include: { estimate: true },
  });
  if (!version) {
    notFound();
  }
  await getDb().$transaction(async (tx) => {
    let draft = await tx.estimateVersion.findFirst({
      where: {
        organizationId: actor.organizationId,
        estimateId: version.estimateId,
        status: "DRAFT",
      },
    });
    if (!draft) {
      const { draft: created } = await ensureDraft(
        tx,
        actor.organizationId,
        version.estimate.projectId,
      );
      draft = created;
      if (version.status === "SAVED") {
        const savedLines = await tx.estimateLineItem.findMany({
          where: { organizationId: actor.organizationId, versionId: version.id },
        });
        for (const line of savedLines) {
          const section = await tx.estimateSection.findFirst({
            where: { id: line.sectionId, organizationId: actor.organizationId },
          });
          const copySection = await sectionFor(
            tx,
            actor.organizationId,
            draft.id,
            section?.name ?? "Scope",
            section?.sortOrder ?? 0,
            section?.areaId ?? null,
          );
          await tx.estimateLineItem.create({
            data: {
              id: createId(),
              organizationId: actor.organizationId,
              versionId: draft.id,
              sectionId: copySection.id,
              scopeItemId: line.scopeItemId,
              productName: line.productName,
              description: line.description,
              quantity: line.quantity,
              unit: line.unit,
              priceBookItemId: line.priceBookItemId,
              priceBookItemVersionId: line.priceBookItemVersionId,
              unitCost: line.unitCost,
              unitPrice: line.unitPrice,
              pricingMethod: line.pricingMethod,
              lineType: line.lineType,
              markupRate: line.markupRate,
              marginRate: line.marginRate,
              taxClass: line.taxClass,
              taxRate: line.taxRate,
              minimumCharge: line.minimumCharge,
              optional: line.optional,
              selected: line.selected,
              requiresReview: line.requiresReview,
              rateSource: line.rateSource,
              contractorEdited: line.contractorEdited,
              sortOrder: line.sortOrder,
            },
          });
        }
      }
    }
    const lines = await tx.estimateLineItem.findMany({
      where: { organizationId: actor.organizationId, versionId: draft.id },
    });
    for (const line of lines) {
      if (!line.priceBookItemId || line.rateSource === "MANUAL" || line.contractorEdited) {
        continue;
      }
      const fresh = await snapshotForItem(
        tx,
        actor.organizationId,
        line.priceBookItemId,
        false,
      );
      await tx.estimateLineItem.update({
        where: { id: line.id },
        data: {
          ...fresh,
          unit: line.unit || fresh.unit,
          selected: line.selected,
          optional: line.optional,
          requiresReview: line.requiresReview && fresh.priceBookItemVersionId === null,
        },
      });
    }
    await reprice(tx, actor.organizationId, draft.id);
  });
}

export async function updateEstimateLine(
  actor: Actor,
  input: {
    id: string;
    productName?: string;
    description: string;
    quantity: string;
    unit: string;
    selected: boolean;
    optional: boolean;
    priceBookItemId: string | null;
    unitPrice?: string | null;
    discountKind: "percent" | "fixed" | null;
    discountValue: string | null;
  },
) {
  assertEdit(actor);
  const line = await getDb().estimateLineItem.findFirst({
    where: { id: input.id, organizationId: actor.organizationId },
  });
  if (!line) {
    notFound();
  }
  await draftOrReject(actor.organizationId, line.versionId);
  await getDb().$transaction(async (tx) => {
    const snapshot =
      input.priceBookItemId === line.priceBookItemId
        ? null
        : await snapshotForItem(tx, actor.organizationId, input.priceBookItemId, false);
    const manualPrice =
      input.unitPrice !== undefined &&
      input.unitPrice !== null &&
      (line.unitPrice === null || !moneyEqual(input.unitPrice, line.unitPrice.toString()));
    await tx.estimateLineItem.update({
      where: { id: line.id },
      data: {
        ...(snapshot ?? {}),
        productName: input.productName ?? line.productName,
        description: input.description,
        quantity: input.quantity,
        unit: input.unit,
        selected: input.selected,
        optional: input.optional,
        discountKind:
          input.discountKind === "percent"
            ? "PERCENT"
            : input.discountKind === "fixed"
              ? "FIXED"
              : null,
        discountValue: input.discountValue,
        contractorEdited: true,
        ...(manualPrice
          ? {
              priceBookItemId: null,
              priceBookItemVersionId: null,
              unitCost: "0",
              unitPrice: input.unitPrice,
              pricingMethod: "UNIT",
              markupRate: null,
              marginRate: null,
              rateSource: "MANUAL",
              requiresReview: false,
            }
          : {
              requiresReview: snapshot ? snapshot.requiresReview : line.requiresReview,
            }),
      },
    });
    await reprice(tx, actor.organizationId, line.versionId);
  });
}

export async function addEstimateLine(
  actor: Actor,
  input: {
    versionId: string;
    sectionId: string;
    description: string;
    quantity: string;
    unit: string;
    priceBookItemId: string | null;
  },
) {
  assertEdit(actor);
  await draftOrReject(actor.organizationId, input.versionId);
  const section = await getDb().estimateSection.findFirst({
    where: {
      id: input.sectionId,
      organizationId: actor.organizationId,
      versionId: input.versionId,
    },
  });
  if (!section) {
    notFound();
  }
  await getDb().$transaction(async (tx) => {
    const snapshot = await snapshotForItem(
      tx,
      actor.organizationId,
      input.priceBookItemId,
      false,
    );
    await tx.estimateLineItem.create({
      data: {
        id: createId(),
        organizationId: actor.organizationId,
        versionId: input.versionId,
        sectionId: section.id,
        productName: input.description,
        description: input.description,
        quantity: input.quantity,
        ...snapshot,
        unit: input.unit,
        contractorEdited: true,
        sortOrder: 1000,
      },
    });
    await reprice(tx, actor.organizationId, input.versionId);
  });
}

export async function addEstimateSection(actor: Actor, versionId: string, name: string) {
  assertEdit(actor);
  await draftOrReject(actor.organizationId, versionId);
  await getDb().estimateSection.create({
    data: { id: createId(), organizationId: actor.organizationId, versionId, name },
  });
}

export async function addEstimateAdjustment(
  actor: Actor,
  input: { versionId: string; label: string; kind: "percent" | "fixed"; value: string },
) {
  assertEdit(actor);
  await draftOrReject(actor.organizationId, input.versionId);
  await getDb().$transaction(async (tx) => {
    await tx.estimateAdjustment.create({
      data: {
        id: createId(),
        organizationId: actor.organizationId,
        versionId: input.versionId,
        label: input.label,
        kind: input.kind === "percent" ? "PERCENT" : "FIXED",
        value: input.value,
      },
    });
    await reprice(tx, actor.organizationId, input.versionId);
  });
}

export async function removeEstimateLine(actor: Actor, id: string) {
  assertEdit(actor);
  const line = await getDb().estimateLineItem.findFirst({
    where: { id, organizationId: actor.organizationId },
  });
  if (!line) {
    notFound();
  }
  await draftOrReject(actor.organizationId, line.versionId);
  await getDb().$transaction(async (tx) => {
    if (line.scopeItemId) {
      await tx.scopeItem.updateMany({
        where: { id: line.scopeItemId, organizationId: actor.organizationId },
        data: { reviewState: "REJECTED", requiresReview: false },
      });
    }
    await tx.estimateLineItem.delete({ where: { id: line.id } });
    await reprice(tx, actor.organizationId, line.versionId);
  });
}

export async function setEstimateFinishTier(
  actor: Actor,
  versionId: string,
  finishTier: "standard" | "high_end",
) {
  assertEdit(actor);
  const version = await draftOrReject(actor.organizationId, versionId);
  const estimate = await getDb().estimate.findFirst({
    where: { id: version.estimateId, organizationId: actor.organizationId },
  });
  if (!estimate) {
    notFound();
  }
  await getDb().$transaction(async (tx) => {
    await tx.estimateVersion.update({
      where: { id: version.id },
      data: { finishTier: finishTierToDb(finishTier) },
    });
    const scopes = await tx.scope.findMany({
      where: {
        organizationId: actor.organizationId,
        walkthrough: { projectId: estimate.projectId, organizationId: actor.organizationId },
      },
    });
    const merged = scopes
      .map((scope) => readStoredRates(scope.regionalRates))
      .filter((rates): rates is NonNullable<typeof rates> => rates !== null)
      .reduce<ReturnType<typeof readStoredRates>>((current, rates) => {
        if (!current) return rates;
        return { ...rates, items: [...current.items, ...rates.items] };
      }, null);
    const lines = await tx.estimateLineItem.findMany({
      where: {
        organizationId: actor.organizationId,
        versionId: version.id,
        rateSource: "REGIONAL",
        contractorEdited: false,
      },
    });
    for (const line of lines) {
      if (!line.scopeItemId) continue;
      const regional = regionalUnitPrice(merged, line.scopeItemId, finishTier);
      if (!regional) continue;
      await tx.estimateLineItem.update({
        where: { id: line.id },
        data: { unitPrice: regional.unitPrice, unit: line.unit || regional.unit },
      });
    }
    await reprice(tx, actor.organizationId, version.id);
  });
}

export async function removeEstimateAdjustment(actor: Actor, id: string) {
  assertEdit(actor);
  const adjustment = await getDb().estimateAdjustment.findFirst({
    where: { id, organizationId: actor.organizationId },
  });
  if (!adjustment) {
    notFound();
  }
  await draftOrReject(actor.organizationId, adjustment.versionId);
  await getDb().$transaction(async (tx) => {
    await tx.estimateAdjustment.delete({ where: { id: adjustment.id } });
    await reprice(tx, actor.organizationId, adjustment.versionId);
  });
}
