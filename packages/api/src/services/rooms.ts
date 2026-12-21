import { mergeRanges, parseRanges, rangesDurationMs, roomKey } from "@scopesnap/ai";
import { roleHasPermission } from "@scopesnap/auth";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { getStorageClient, playbackUrlSeconds, StorageNotConfiguredError, type StorageClient } from "@scopesnap/storage";
import { roomsReviewSchema, type RoomsConfirm, type RoomsReview } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import type { Actor } from "./records";
import { badRequest, notFound, writeAudit } from "./records";
import { duplicateRoomNames, roomsOverlap } from "./room-rules";
import { queueScopeRun, type ScopeQueueState } from "./scope";

function assertCapture(actor: Actor): void {
  if (!roleHasPermission(actor.role, "walkthrough:capture")) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to do that." });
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

export async function getRoomsReview(actor: Actor, walkthroughId: string): Promise<RoomsReview> {
  const db = getDb();
  const walkthrough = await db.walkthrough.findFirst({
    where: { id: walkthroughId, organizationId: actor.organizationId },
    include: { segments: true },
  });
  if (!walkthrough) {
    notFound();
  }
  const rows = await db.roomProposal.findMany({
    where: { organizationId: actor.organizationId, walkthroughId, status: { in: ["PROPOSED", "CONFIRMED"] } },
    orderBy: [{ generation: "desc" }, { sortOrder: "asc" }],
  });
  const awaiting = rows.some((row) => row.status === "PROPOSED");
  const shown = rows.filter((row) => row.status === (awaiting ? "PROPOSED" : "CONFIRMED"));
  const state = awaiting ? "awaiting_confirmation" : shown.length > 0 ? "confirmed" : "none";

  const startedAt = walkthrough.startedAt.getTime();
  const segmentOffset = new Map(
    walkthrough.segments.map((segment) => [segment.id, Math.max(0, segment.startedAt.getTime() - startedAt)]),
  );
  const recordedMs = walkthrough.segments.reduce(
    (highest, segment) => Math.max(highest, (segmentOffset.get(segment.id) ?? 0) + (segment.durationMs ?? 0)),
    0,
  );
  const wallClockMs = walkthrough.endedAt ? Math.max(0, walkthrough.endedAt.getTime() - startedAt) : 0;

  const cited = shown.flatMap((row) => row.citedSegmentIds);
  const [segments, frames, run] = await Promise.all([
    cited.length === 0
      ? Promise.resolve([])
      : db.transcriptSegment.findMany({
          where: { organizationId: actor.organizationId, id: { in: cited } },
          select: { id: true, text: true },
        }),
    db.evidenceReference.findMany({
      where: {
        organizationId: actor.organizationId,
        walkthroughId,
        kind: "FRAME",
        mediaAssetId: { not: null },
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
          ranges.some((range) => candidate.atMs >= range.startMs && candidate.atMs < range.endMs),
      );
      let thumbnailUrl: string | null = null;
      if (storage && frame?.objectKey) {
        const signed = await storage.presignDownload({ key: frame.objectKey, expiresInSeconds: playbackUrlSeconds });
        thumbnailUrl = signed.url;
      }
      const first = row.citedSegmentIds.map((id) => textById.get(id)).find((text) => text !== undefined);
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

  const lastEnd = rooms.reduce((highest, room) => Math.max(highest, ...room.ranges.map((range) => range.endMs), 0), 0);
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
 * Turns the person's final room list into property areas and queues the rest of the pipeline.
 * A room that is not in the list is rejected. A room with a new id is one the person added.
 */
export async function confirmRooms(
  actor: Actor,
  input: RoomsConfirm,
): Promise<{ state: ScopeQueueState; generation: number | null }> {
  assertCapture(actor);
  const db = getDb();
  const walkthrough = await db.walkthrough.findFirst({
    where: { id: input.walkthroughId, organizationId: actor.organizationId },
    include: { project: { select: { propertyId: true } } },
  });
  if (!walkthrough) {
    notFound();
  }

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

  const proposals = await db.roomProposal.findMany({
    where: { organizationId: actor.organizationId, walkthroughId: input.walkthroughId },
  });
  if (!proposals.some((row) => row.status === "PROPOSED")) {
    badRequest("These rooms were already confirmed.");
  }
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
  const generation = proposals.reduce((highest, row) => Math.max(highest, row.generation), 1);

  await db.$transaction(async (tx) => {
    const areas = await tx.propertyArea.findMany({
      where: { organizationId: actor.organizationId, propertyId: walkthrough.project.propertyId, archivedAt: null },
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
    const submitted = new Set(input.rooms.map((room) => room.id));

    for (const [index, room] of input.rooms.entries()) {
      const ranges = mergeRanges(room.ranges);
      const key = roomKey(room.name) || room.name.trim().toLowerCase();
      let areaId = areaByKey.get(key);
      if (!areaId) {
        areaId = createId();
        await tx.propertyArea.create({
          data: {
            id: areaId,
            organizationId: actor.organizationId,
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
          data: { name: room.name, ranges, sortOrder: index, status: "CONFIRMED", areaId },
        });
      } else {
        await tx.roomProposal.create({
          data: {
            id: room.id,
            organizationId: actor.organizationId,
            walkthroughId: input.walkthroughId,
            generation,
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
      // The room marker the phone would have written by hand, placed where the room starts.
      await tx.walkthroughAreaChange.create({
        data: {
          id: createId(),
          organizationId: actor.organizationId,
          walkthroughId: input.walkthroughId,
          areaId,
          label: room.name,
          createdAt: new Date(walkthrough.startedAt.getTime() + (ranges[0]?.startMs ?? 0)),
        },
      });
    }

    const dropped = proposals.filter((row) => row.status === "PROPOSED" && !submitted.has(row.id));
    if (dropped.length > 0) {
      await tx.roomProposal.updateMany({
        where: { organizationId: actor.organizationId, id: { in: dropped.map((row) => row.id) } },
        data: { status: "REJECTED" },
      });
    }
  });

  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "rooms.confirm",
    resourceType: "Walkthrough",
    resourceId: input.walkthroughId,
  });

  return queueScopeRun({
    organizationId: actor.organizationId,
    walkthroughId: input.walkthroughId,
    requestedStart: "observe",
  });
}
