import { mergeRanges, parseRanges, rangesDurationMs, roomKey } from "@scopesnap/ai";
import { roleHasPermission } from "@scopesnap/auth";
import { createId } from "@scopesnap/domain";
import { getDb, type Prisma } from "@scopesnap/db";
import {
  getStorageClient,
  playbackUrlSeconds,
  StorageNotConfiguredError,
  type StorageClient,
} from "@scopesnap/storage";
import {
  roomsReviewSchema,
  type RoomsConfirm,
  type RoomsReview,
} from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import type { Actor } from "./records";
import { badRequest, notFound, writeAudit } from "./records";
import { lockEvidenceRevision } from "./evidence-revision";
import { logPipeline } from "./pipeline-log";
import { duplicateRoomNames, roomsOverlap } from "./room-rules";
import { queueScopeRun, type ScopeQueueState } from "./scope";

type RoomWrite = {
  id: string;
  name: string;
  ranges: { startMs: number; endMs: number }[];
};

function assertCapture(actor: Actor): void {
  if (!roleHasPermission(actor.role, "walkthrough:capture")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to do that.",
    });
  }
}

function openStorage(): StorageClient | null {
  try {
    return getStorageClient();
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return null;
    }
    throw error;
  }
}

function markerTime(startedAt: Date, ranges: readonly { startMs: number }[]): Date {
  return new Date(startedAt.getTime() + (ranges[0]?.startMs ?? 0));
}

async function replaceAcceptedMarkers(
  tx: Parameters<Parameters<ReturnType<typeof getDb>["$transaction"]>[0]>[0],
  input: {
    organizationId: string;
    walkthroughId: string;
    startedAt: Date;
    previous: readonly { areaId: string | null; ranges: unknown }[];
  },
): Promise<void> {
  for (const room of input.previous) {
    if (!room.areaId) {
      continue;
    }
    const ranges = parseRanges(room.ranges);
    await tx.walkthroughAreaChange.deleteMany({
      where: {
        organizationId: input.organizationId,
        walkthroughId: input.walkthroughId,
        areaId: room.areaId,
        createdAt: markerTime(input.startedAt, ranges),
      },
    });
  }
}

/**
 * Turns a room list into property areas and walkthrough markers. Used both when code accepts
 * the model's rooms and when a person later revises that list.
 */
export async function applyAcceptedRooms(
  input: {
    organizationId: string;
    walkthroughId: string;
    generation: number;
    rooms: readonly RoomWrite[];
    previous: readonly {
      id: string;
      status: string;
      areaId: string | null;
      ranges: unknown;
    }[];
  },
  transaction?: Prisma.TransactionClient,
): Promise<void> {
  const db = transaction ?? getDb();
  const walkthrough = await db.walkthrough.findFirst({
    where: { id: input.walkthroughId, organizationId: input.organizationId },
    include: { project: { select: { propertyId: true } } },
  });
  if (!walkthrough) {
    throw new Error("Walkthrough was not found.");
  }
  const mine = new Map(input.previous.map((row) => [row.id, row]));
  const submitted = new Set(input.rooms.map((room) => room.id));

  const persist = async (tx: Prisma.TransactionClient) => {
    await replaceAcceptedMarkers(tx, {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      startedAt: walkthrough.startedAt,
      previous: input.previous.filter((row) => row.status === "CONFIRMED"),
    });

    const areas = await tx.propertyArea.findMany({
      where: {
        organizationId: input.organizationId,
        propertyId: walkthrough.project.propertyId,
        archivedAt: null,
      },
      select: { id: true, name: true },
    });
    const areaByKey = new Map<string, string>();
    for (const area of areas) {
      const key = roomKey(area.name);
      if (key && !areaByKey.has(key)) {
        areaByKey.set(key, area.id);
      }
    }
    let nextSort = areas.length;

    for (const [index, room] of input.rooms.entries()) {
      const ranges = mergeRanges(room.ranges);
      const key = roomKey(room.name) || room.name.trim().toLowerCase();
      let areaId = areaByKey.get(key);
      if (!areaId) {
        areaId = createId();
        await tx.propertyArea.create({
          data: {
            id: areaId,
            organizationId: input.organizationId,
            propertyId: walkthrough.project.propertyId,
            name: room.name,
            sortOrder: nextSort,
          },
        });
        nextSort += 1;
        areaByKey.set(key, areaId);
      }
      const prior = mine.get(room.id);
      if (prior) {
        await tx.roomProposal.update({
          where: { id: prior.id },
          data: {
            name: room.name,
            ranges,
            sortOrder: index,
            status: "CONFIRMED",
            areaId,
          },
        });
      } else {
        await tx.roomProposal.create({
          data: {
            id: room.id,
            organizationId: input.organizationId,
            walkthroughId: input.walkthroughId,
            generation: input.generation,
            sortOrder: index,
            name: room.name,
            modelName: room.name,
            confidence: 100,
            announcedByVoice: false,
            needsReview: false,
            status: "CONFIRMED",
            ranges,
            citedSegmentIds: [],
            citedEvidenceIds: [],
            areaId,
          },
        });
      }
      await tx.walkthroughAreaChange.create({
        data: {
          id: createId(),
          organizationId: input.organizationId,
          walkthroughId: input.walkthroughId,
          areaId,
          label: room.name,
          createdAt: markerTime(walkthrough.startedAt, ranges),
        },
      });
    }

    const dropped = input.previous.filter(
      (row) =>
        (row.status === "PROPOSED" || row.status === "CONFIRMED") &&
        !submitted.has(row.id),
    );
    if (dropped.length > 0) {
      await tx.roomProposal.updateMany({
        where: {
          organizationId: input.organizationId,
          id: { in: dropped.map((row) => row.id) },
        },
        data: { status: "REJECTED" },
      });
    }
  };
  if (transaction) {
    await persist(transaction);
  } else {
    await getDb().$transaction(persist);
  }
}

/** Accepts leftover or freshly proposed rooms so scope can draft without a person. */
export async function acceptProposedRooms(
  input: {
    organizationId: string;
    walkthroughId: string;
    generation?: number;
  },
  transaction?: Prisma.TransactionClient,
): Promise<boolean> {
  if (!transaction) {
    return getDb().$transaction(async (tx) => {
      const current = await lockEvidenceRevision(tx, input);
      if (!current || current.evidenceRevision !== current.processedEvidenceRevision)
        return false;
      return acceptProposedRooms(input, tx);
    });
  }
  const db = transaction;
  const proposals = await db.roomProposal.findMany({
    where: { organizationId: input.organizationId, walkthroughId: input.walkthroughId },
    orderBy: { sortOrder: "asc" },
  });
  const proposed = proposals.filter(
    (row) =>
      row.status === "PROPOSED" &&
      (input.generation === undefined || row.generation === input.generation),
  );
  if (proposed.length === 0 && input.generation === undefined) {
    logPipeline("rooms.accept", {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      status: "skipped",
      reason: "no_proposed_rooms",
      confirmedCount: proposals.filter((row) => row.status === "CONFIRMED").length,
    });
    return false;
  }
  const generation =
    input.generation ??
    proposals.reduce((highest, row) => Math.max(highest, row.generation), 1);
  await applyAcceptedRooms(
    {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      generation,
      rooms: proposed.map((row) => ({
        id: row.id,
        name: row.name,
        ranges: parseRanges(row.ranges),
      })),
      previous: proposals,
    },
    transaction,
  );
  await writeAudit(
    {
      organizationId: input.organizationId,
      actorUserId: null,
      action: "rooms.accept",
      resourceType: "Walkthrough",
      resourceId: input.walkthroughId,
    },
    db,
  );
  logPipeline("rooms.accept", {
    organizationId: input.organizationId,
    walkthroughId: input.walkthroughId,
    generation,
    status: "accepted",
    acceptedCount: proposed.length,
    roomNames: proposed.map((row) => row.name),
    needsReviewCount: proposed.filter((row) => row.needsReview).length,
  });
  return proposed.length > 0;
}

export async function getRoomsReview(
  actor: Actor,
  walkthroughId: string,
): Promise<RoomsReview> {
  const db = getDb();
  const walkthrough = await db.walkthrough.findFirst({
    where: { id: walkthroughId, organizationId: actor.organizationId },
    include: { segments: { where: { deletedAt: null } } },
  });
  if (!walkthrough) {
    notFound();
  }
  const rows = await db.roomProposal.findMany({
    where: {
      organizationId: actor.organizationId,
      walkthroughId,
      status: { in: ["PROPOSED", "CONFIRMED"] },
    },
    orderBy: [{ generation: "desc" }, { sortOrder: "asc" }],
  });
  const confirmed = rows.filter((row) => row.status === "CONFIRMED");
  const proposed = rows.filter((row) => row.status === "PROPOSED");
  const stale = walkthrough.evidenceRevision !== walkthrough.processedEvidenceRevision;
  const shown = stale ? [] : confirmed.length > 0 ? confirmed : proposed;
  const state =
    shown.length === 0
      ? "none"
      : confirmed.length > 0
        ? "confirmed"
        : "awaiting_confirmation";

  const startedAt = walkthrough.startedAt.getTime();
  const segmentOffset = new Map(
    walkthrough.segments.map((segment) => [
      segment.id,
      Math.max(0, segment.startedAt.getTime() - startedAt),
    ]),
  );
  const recordedMs = walkthrough.segments.reduce(
    (highest, segment) =>
      Math.max(highest, (segmentOffset.get(segment.id) ?? 0) + (segment.durationMs ?? 0)),
    0,
  );
  const wallClockMs = walkthrough.endedAt
    ? Math.max(0, walkthrough.endedAt.getTime() - startedAt)
    : 0;

  const cited = shown.flatMap((row) => row.citedSegmentIds);
  const [segments, frames, run] = await Promise.all([
    cited.length === 0
      ? Promise.resolve([])
      : db.transcriptSegment.findMany({
          where: {
            organizationId: actor.organizationId,
            id: { in: cited },
            transcript: { mediaAsset: { deletedAt: null } },
          },
          select: { id: true, text: true },
        }),
    db.evidenceReference.findMany({
      where: {
        organizationId: actor.organizationId,
        walkthroughId,
        kind: "FRAME",
        deletedAt: null,
        mediaAsset: { deletedAt: null },
        segmentId: { not: null },
        offsetMs: { not: null },
      },
      include: { mediaAsset: { select: { objectKey: true } } },
      orderBy: { createdAt: "asc" },
    }),
    db.aiRun.findFirst({
      where: { organizationId: actor.organizationId, walkthroughId },
      orderBy: { generation: "desc" },
      select: { mock: true },
    }),
  ]);
  const textById = new Map(segments.map((segment) => [segment.id, segment.text]));
  const placed = frames.map((frame) => ({
    atMs: (segmentOffset.get(frame.segmentId ?? "") ?? 0) + (frame.offsetMs ?? 0),
    objectKey: frame.mediaAsset?.objectKey ?? null,
  }));

  const storage = openStorage();
  const rooms = await Promise.all(
    shown.map(async (row) => {
      const ranges = parseRanges(row.ranges);
      const frame = placed.find(
        (candidate) =>
          candidate.objectKey !== null &&
          ranges.some(
            (range) => candidate.atMs >= range.startMs && candidate.atMs < range.endMs,
          ),
      );
      let thumbnailUrl: string | null = null;
      if (storage && frame?.objectKey) {
        const signed = await storage.presignDownload({
          key: frame.objectKey,
          expiresInSeconds: playbackUrlSeconds,
        });
        thumbnailUrl = signed.url;
      }
      const first = row.citedSegmentIds
        .map((id) => textById.get(id))
        .find((text) => text !== undefined);
      return {
        id: row.id,
        name: row.name,
        modelName: row.modelName,
        confidence: row.confidence,
        announcedByVoice: row.announcedByVoice,
        needsReview: row.needsReview,
        status: row.status,
        ranges,
        durationMs: rangesDurationMs(ranges),
        areaId: row.areaId,
        announcement: first ? first.slice(0, 160) : null,
        thumbnailUrl,
      };
    }),
  );

  const lastEnd = rooms.reduce(
    (highest, room) => Math.max(highest, ...room.ranges.map((range) => range.endMs), 0),
    0,
  );
  return roomsReviewSchema.parse({
    walkthroughId,
    mock: run?.mock ?? false,
    canConfirm: roleHasPermission(actor.role, "walkthrough:capture"),
    durationMs: Math.max(recordedMs, wallClockMs, lastEnd),
    state,
    rooms,
  });
}

/**
 * Revises the accepted room list and redrafts suggested scope. A leftover proposed list is
 * accepted the same way. A room that is not in the list is rejected. A new id adds a room.
 */
export async function confirmRooms(
  actor: Actor,
  input: RoomsConfirm,
): Promise<{ state: ScopeQueueState; generation: number | null }> {
  assertCapture(actor);
  const names = input.rooms.map((room) => room.name);
  if (new Set(input.rooms.map((room) => room.id)).size !== input.rooms.length) {
    badRequest("A room appears twice in the list.");
  }
  if (duplicateRoomNames(names).length > 0) {
    badRequest("Two rooms have the same name. Merge them into one room.");
  }
  if (roomsOverlap(input.rooms)) {
    badRequest("Two rooms cover the same moment. Adjust their times.");
  }

  await getDb().$transaction(async (db) => {
    const walkthrough = await lockEvidenceRevision(db, {
      organizationId: actor.organizationId,
      walkthroughId: input.walkthroughId,
    });
    if (!walkthrough) notFound();
    if (walkthrough.evidenceRevision !== walkthrough.processedEvidenceRevision) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "Submit the remaining evidence before reviewing rooms.",
      });
    }
    const pending = await db.aiRun.count({
      where: {
        organizationId: actor.organizationId,
        walkthroughId: input.walkthroughId,
        status: "PENDING",
        evidenceRevision: walkthrough.evidenceRevision,
      },
    });
    if (pending > 0) {
      badRequest(
        "Scope is still drafting. Wait until review is ready before changing rooms.",
      );
    }

    const proposals = await db.roomProposal.findMany({
      where: { organizationId: actor.organizationId, walkthroughId: input.walkthroughId },
    });
    const mine = new Map(proposals.map((row) => [row.id, row]));
    const foreign = await db.roomProposal.findMany({
      where: {
        id: { in: input.rooms.map((room) => room.id).filter((id) => !mine.has(id)) },
      },
      select: { id: true },
    });
    if (foreign.length > 0) {
      badRequest("A room id is not valid for this walkthrough.");
    }
    const generation = proposals.reduce(
      (highest, row) => Math.max(highest, row.generation),
      1,
    );

    await applyAcceptedRooms(
      {
        organizationId: actor.organizationId,
        walkthroughId: input.walkthroughId,
        generation,
        rooms: input.rooms,
        previous: proposals,
      },
      db,
    );

    await writeAudit(
      {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "rooms.confirm",
        resourceType: "Walkthrough",
        resourceId: input.walkthroughId,
      },
      db,
    );
  });

  return queueScopeRun({
    organizationId: actor.organizationId,
    walkthroughId: input.walkthroughId,
    requestedStart: "dimensions",
  });
}
