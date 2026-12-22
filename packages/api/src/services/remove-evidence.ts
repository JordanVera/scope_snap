import { roleHasPermission } from "@scopesnap/auth";
import { getDb, type Prisma } from "@scopesnap/db";
import { createId } from "@scopesnap/domain";
import type { RemoveEvidence, RemoveEvidenceResult } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import {
  lockWalkthrough,
  purgeRetiredEvidence,
  scheduleObjectPurges,
} from "./evidence-storage";
import { errorName, logPipeline } from "./pipeline-log";
import { notFound, type Actor } from "./records";

export async function removeEvidence(
  actor: Actor,
  input: RemoveEvidence,
): Promise<RemoveEvidenceResult> {
  const { organizationId } = actor;
  const visit = { organizationId, walkthroughId: input.walkthroughId };
  const videoIds = [
    ...new Set(
      input.items.filter((item) => item.kind === "video").map((item) => item.id),
    ),
  ];
  const photoIds = [
    ...new Set(
      input.items.filter((item) => item.kind === "photo").map((item) => item.id),
    ),
  ];
  const walk = { id: visit.walkthroughId, organizationId };
  const db = getDb();

  const result = await db.$transaction(async (tx) => {
    if (!(await lockWalkthrough(tx, visit))) {
      notFound();
    }
    const walkthrough = await tx.walkthrough.findFirstOrThrow({
      where: walk,
      select: {
        evidenceRevision: true,
        uploadsCompletedAt: true,
        aiRuns: { take: 1, select: { id: true } },
        scope: { select: { id: true } },
      },
    });
    // Older visits may already have generated scope but predate uploadsCompletedAt.
    const permission =
      walkthrough.uploadsCompletedAt || walkthrough.aiRuns.length || walkthrough.scope
        ? "estimate:edit"
        : "walkthrough:capture";
    if (!roleHasPermission(actor.role, permission)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You do not have permission to remove this evidence.",
      });
    }

    const segments = { ...visit, kind: "VIDEO" as const, id: { in: videoIds } };
    const photos = { ...visit, kind: "PHOTO" as const, id: { in: photoIds } };
    const existingVideos = await tx.walkthroughSegment.count({ where: segments });
    const existingPhotos = await tx.evidenceReference.findMany({
      where: photos,
      select: { mediaAssetId: true },
    });
    if (existingVideos !== videoIds.length || existingPhotos.length !== photoIds.length) {
      notFound();
    }

    const deletedAt = new Date();
    const active = { deletedAt: null };
    const videosRemoved = await tx.walkthroughSegment.updateMany({
      where: { ...segments, ...active },
      data: { deletedAt, durationMs: null },
    });
    const photosRemoved = await tx.evidenceReference.updateMany({
      where: { ...photos, ...active },
      data: { deletedAt },
    });
    if (!videosRemoved.count && !photosRemoved.count) {
      return { evidenceRevision: walkthrough.evidenceRevision };
    }

    const selectedAssets: Prisma.MediaAssetWhereInput[] = [
      { segmentId: { in: videoIds }, kind: "VIDEO" },
      { captureEntryId: { in: photoIds } },
      {
        id: {
          in: existingPhotos.flatMap(({ mediaAssetId }) =>
            mediaAssetId ? [mediaAssetId] : [],
          ),
        },
      },
    ];
    const assets = await tx.mediaAsset.findMany({
      where: visit,
      select: { id: true, objectKey: true, parentAssetId: true, deletedAt: true },
    });
    const retiredIds = new Set(
      (
        await tx.mediaAsset.findMany({
          where: { ...visit, ...active, OR: selectedAssets },
          select: { id: true },
        })
      ).map(({ id }) => id),
    );
    // Audio for speech can be a derivative of the preview audio, not the original.
    const children = new Map<string, string[]>();
    for (const asset of assets) {
      if (asset.parentAssetId) {
        const siblings = children.get(asset.parentAssetId) ?? [];
        siblings.push(asset.id);
        children.set(asset.parentAssetId, siblings);
      }
    }
    for (const id of retiredIds) {
      for (const child of children.get(id) ?? []) {
        retiredIds.add(child);
      }
    }
    const assetIds = [...retiredIds];
    const uploads = await tx.mediaUpload.findMany({
      where: {
        ...visit,
        status: { not: "ABANDONED" },
        OR: [
          { segmentId: { in: videoIds }, kind: "VIDEO" },
          { captureEntryId: { in: photoIds } },
          { mediaAssetId: { in: assetIds } },
        ],
      },
      select: { id: true, objectKey: true },
    });
    const pending = await tx.mediaStorageCleanup.findMany({
      where: { ...visit, sourceAssetId: { in: assetIds } },
      select: { objectKey: true, multipart: true },
    });
    const purges = new Map<string, boolean>();
    for (const asset of assets) {
      if (!asset.deletedAt && retiredIds.has(asset.id)) {
        purges.set(asset.objectKey, false);
      }
    }
    for (const row of pending) {
      purges.set(row.objectKey, row.multipart);
    }
    for (const upload of uploads) {
      purges.set(upload.objectKey, true);
    }
    await scheduleObjectPurges(tx, visit, purges, deletedAt);

    await tx.mediaUpload.updateMany({
      where: { ...visit, id: { in: uploads.map(({ id }) => id) } },
      data: { status: "ABANDONED", byteSize: 0 },
    });
    await tx.mediaAsset.updateMany({
      where: { ...visit, id: { in: assetIds }, ...active },
      data: {
        deletedAt,
        checksumSha256: null,
        multipartEtag: null,
        byteSize: 0,
        processingEnqueuedAt: null,
      },
    });
    await tx.processingJob.deleteMany({
      where: { organizationId, mediaAssetId: { in: assetIds } },
    });
    await tx.evidenceReference.updateMany({
      where: {
        ...visit,
        ...active,
        kind: { in: ["BOOKMARK", "FRAME"] },
        OR: [{ segmentId: { in: videoIds } }, { mediaAssetId: { in: assetIds } }],
      },
      data: { deletedAt, offsetMs: null },
    });
    // Keep transcript IDs and timings for existing citations, but erase media-derived text.
    const transcriptWhere = { ...visit, mediaAssetId: { in: assetIds } };
    await tx.transcript.updateMany({
      where: transcriptWhere,
      data: { originalText: "", language: null },
    });
    await tx.transcriptSegment.updateMany({
      where: { organizationId, transcript: transcriptWhere },
      data: { text: "", speakerLabel: null },
    });
    await tx.auditLog.create({
      data: {
        id: createId(),
        organizationId,
        actorUserId: actor.userId,
        action: "walkthrough.evidence.remove",
        resourceType: "Walkthrough",
        resourceId: visit.walkthroughId,
      },
    });
    // A deletion before the first upload handoff changes the draft's baseline,
    // not the validity of results. Its first Submit still uses the normal auto-start.
    const notYetSubmitted =
      !walkthrough.uploadsCompletedAt && !(await tx.aiRun.count({ where: visit }));
    return tx.walkthrough.update({
      where: walk,
      data: {
        evidenceRevision: { increment: 1 },
        ...(notYetSubmitted
          ? { processedEvidenceRevision: walkthrough.evidenceRevision + 1 }
          : {}),
      },
      select: { evidenceRevision: true },
    });
  });

  try {
    await purgeRetiredEvidence(visit);
  } catch (error) {
    // Tombstones and storage intents are already committed; the worker retries cleanup.
    logPipeline(
      "media.purge.deferred",
      { ...visit, errorName: errorName(error) },
      "warn",
    );
  }
  return result;
}
