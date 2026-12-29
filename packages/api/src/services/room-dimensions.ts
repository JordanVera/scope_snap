import { roleHasPermission } from "@scopesnap/auth";
import { getDb } from "@scopesnap/db";
import { createId } from "@scopesnap/domain";
import {
  applyRoomQuantity,
  convertRoomSize,
  deriveRoomQuantities,
  formatRoomDimensionNote,
  preferredLengthUnit,
  type MeasurementSystemName,
  type RoomSize,
} from "@scopesnap/estimating";
import { TRPCError } from "@trpc/server";
import { buildEstimateDraft } from "./estimate";
import { badRequest, notFound, writeAudit, type Actor } from "./records";

function assertEdit(actor: Actor): void {
  if (!roleHasPermission(actor.role, "estimate:edit")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to do that.",
    });
  }
}

function roomSize(row: {
  length: { toString(): string };
  width: { toString(): string };
  height: { toString(): string } | null;
  unit: string;
  lengthOrigin: "STATED" | "MEASURED" | "ESTIMATED";
  widthOrigin: "STATED" | "MEASURED" | "ESTIMATED";
  heightOrigin: "STATED" | "MEASURED" | "ESTIMATED" | null;
}): RoomSize {
  return {
    length: row.length.toString(),
    width: row.width.toString(),
    height: row.height?.toString() ?? null,
    unit: row.unit,
    lengthOrigin: row.lengthOrigin,
    widthOrigin: row.widthOrigin,
    heightOrigin: row.heightOrigin,
  };
}

export function presentRoomDimension(
  row: {
    length: { toString(): string };
    width: { toString(): string };
    height: { toString(): string } | null;
    unit: string;
    lengthOrigin: "STATED" | "MEASURED" | "ESTIMATED";
    widthOrigin: "STATED" | "MEASURED" | "ESTIMATED";
    heightOrigin: "STATED" | "MEASURED" | "ESTIMATED" | null;
    requiresReview: boolean;
  },
  measurementSystem: MeasurementSystemName | string | null = "IMPERIAL",
): {
  dimensionNote: string | null;
  dimensionsEstimated: boolean;
  length: string;
  width: string;
  height: string | null;
  unit: string;
} {
  const converted = convertRoomSize(
    {
      length: row.length.toString(),
      width: row.width.toString(),
      height: row.height?.toString() ?? null,
      unit: row.unit,
    },
    preferredLengthUnit(measurementSystem),
  );
  try {
    const quantities = deriveRoomQuantities(converted);
    const estimated =
      row.requiresReview ||
      row.lengthOrigin === "ESTIMATED" ||
      row.widthOrigin === "ESTIMATED" ||
      row.heightOrigin === "ESTIMATED";
    return {
      dimensionNote: formatRoomDimensionNote({
        ...converted,
        estimated,
        quantities,
      }),
      dimensionsEstimated: estimated,
      length: converted.length,
      width: converted.width,
      height: converted.height,
      unit: converted.unit,
    };
  } catch {
    return {
      dimensionNote: null,
      dimensionsEstimated: row.requiresReview,
      length: converted.length,
      width: converted.width,
      height: converted.height,
      unit: converted.unit,
    };
  }
}

export async function applyRoomQuantities(input: {
  organizationId: string;
  walkthroughId: string;
}): Promise<void> {
  const db = getDb();
  const [items, dimensions] = await Promise.all([
    db.scopeItem.findMany({
      where: {
        organizationId: input.organizationId,
        reviewState: { in: ["SUGGESTED", "APPROVED", "EDITED"] },
        scope: { walkthroughId: input.walkthroughId },
      },
      include: { section: true },
    }),
    db.roomDimension.findMany({
      where: {
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
      },
    }),
  ]);
  const byArea = new Map(dimensions.map((row) => [row.areaId, roomSize(row)]));
  for (const item of items) {
    if (item.reviewState === "EDITED" && (item.quantityOrigin === "STATED" || item.quantityOrigin === "MEASURED")) {
      continue;
    }
    const room = item.section.areaId ? (byArea.get(item.section.areaId) ?? null) : null;
    const applied = applyRoomQuantity({
      quantity: item.quantity?.toString() ?? null,
      unit: item.unit,
      origin: item.quantityOrigin,
      requiresReview: item.requiresReview,
      surface: item.surface,
      title: item.title,
      room,
    });
    if (
      applied.quantity === (item.quantity?.toString() ?? null) &&
      applied.unit === item.unit &&
      applied.origin === item.quantityOrigin &&
      applied.requiresReview === item.requiresReview &&
      applied.surface === item.surface
    ) {
      continue;
    }
    await db.scopeItem.update({
      where: { id: item.id },
      data: {
        quantity: applied.quantity,
        unit: applied.unit,
        quantityOrigin: applied.origin,
        requiresReview: applied.requiresReview,
        surface: applied.surface,
      },
    });
  }
}

export async function updateRoomDimensions(
  actor: Actor,
  input: {
    versionId: string;
    sectionId: string;
    length: string;
    width: string;
    height: string;
    unit: string;
  },
) {
  assertEdit(actor);
  const db = getDb();
  const version = await db.estimateVersion.findFirst({
    where: {
      id: input.versionId,
      organizationId: actor.organizationId,
      status: "DRAFT",
    },
    include: { estimate: true },
  });
  if (!version) {
    notFound();
  }
  const section = await db.estimateSection.findFirst({
    where: {
      id: input.sectionId,
      organizationId: actor.organizationId,
      versionId: version.id,
    },
  });
  if (!section?.areaId) {
    badRequest("That section is not tied to a room.");
  }
  const settings = await db.organizationSettings.findFirst({
    where: { organizationId: actor.organizationId },
    select: { measurementSystem: true },
  });
  const preferred = preferredLengthUnit(settings?.measurementSystem);
  const converted = convertRoomSize(
    {
      length: input.length,
      width: input.width,
      height: input.height,
      unit: input.unit,
    },
    preferred,
  );
  try {
    deriveRoomQuantities(converted);
  } catch (error) {
    badRequest(error instanceof Error ? error.message : "Those dimensions are not valid.");
  }
  const walkthrough = await db.walkthrough.findFirst({
    where: {
      organizationId: actor.organizationId,
      projectId: version.estimate.projectId,
      roomDimensions: { some: { areaId: section.areaId } },
    },
    orderBy: { createdAt: "desc" },
  });
  const fallback = walkthrough
    ? walkthrough
    : await db.walkthrough.findFirst({
        where: {
          organizationId: actor.organizationId,
          projectId: version.estimate.projectId,
        },
        orderBy: { createdAt: "desc" },
      });
  if (!fallback) {
    notFound();
  }
  await db.roomDimension.upsert({
    where: {
      organizationId_walkthroughId_areaId: {
        organizationId: actor.organizationId,
        walkthroughId: fallback.id,
        areaId: section.areaId,
      },
    },
    create: {
      id: createId(),
      organizationId: actor.organizationId,
      walkthroughId: fallback.id,
      areaId: section.areaId,
      length: converted.length,
      width: converted.width,
      height: converted.height,
      unit: converted.unit,
      lengthOrigin: "STATED",
      widthOrigin: "STATED",
      heightOrigin: "STATED",
      requiresReview: false,
      generation: 1,
      citedSegmentIds: [],
      citedEvidenceIds: [],
      citedMeasurementIds: [],
      citedNoteIds: [],
    },
    update: {
      length: converted.length,
      width: converted.width,
      height: converted.height,
      unit: converted.unit,
      lengthOrigin: "STATED",
      widthOrigin: "STATED",
      heightOrigin: "STATED",
      requiresReview: false,
    },
  });
  await applyRoomQuantities({
    organizationId: actor.organizationId,
    walkthroughId: fallback.id,
  });
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "estimate.roomDimensions",
    resourceType: "EstimateVersion",
    resourceId: version.id,
  });
  await buildEstimateDraft({
    organizationId: actor.organizationId,
    projectId: version.estimate.projectId,
    actorUserId: actor.userId,
  });
}

export async function dimensionsForProject(
  organizationId: string,
  projectId: string,
): Promise<Map<string, ReturnType<typeof presentRoomDimension>>> {
  const [rows, settings] = await Promise.all([
    getDb().roomDimension.findMany({
      where: {
        organizationId,
        walkthrough: { projectId, organizationId },
      },
      orderBy: { updatedAt: "desc" },
    }),
    getDb().organizationSettings.findFirst({
      where: { organizationId },
      select: { measurementSystem: true },
    }),
  ]);
  const byArea = new Map<string, ReturnType<typeof presentRoomDimension>>();
  for (const row of rows) {
    if (!byArea.has(row.areaId)) {
      byArea.set(row.areaId, presentRoomDimension(row, settings?.measurementSystem ?? "IMPERIAL"));
    }
  }
  return byArea;
}
