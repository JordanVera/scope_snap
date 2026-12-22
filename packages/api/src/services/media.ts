import { createId } from "@scopesnap/domain";
import { roleHasPermission } from "@scopesnap/auth";
import { getDb } from "@scopesnap/db";
import {
  assertUploadAllowed,
  getStorageClient,
  mediaProcessTaskId,
  originalObjectKey,
  partSizeBytes,
  planPartRanges,
  processingState,
  stagesForUploadKind,
  StorageLimitError,
  StorageNotConfiguredError,
  uploadUrlSeconds,
  type ProcessingStageName,
  type UploadKindName,
} from "@scopesnap/storage";
import type {
  ProcessingSnapshot,
  UploadComplete,
  UploadCompleteResult,
  UploadCreate,
  UploadTarget,
} from "@scopesnap/validators";
import { processingSnapshotSchema, uploadCompleteResultSchema, uploadTargetSchema } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import type { Actor } from "./records";
import { badRequest, isUniqueViolation, notFound, writeAudit } from "./records";

const stageToEnum = {
  probe: "PROBE",
  thumbnail: "THUMBNAIL",
  audio: "AUDIO",
  frames: "FRAMES",
} as const;

const enumToStage: Record<(typeof stageToEnum)[ProcessingStageName], ProcessingStageName> = {
  PROBE: "probe",
  THUMBNAIL: "thumbnail",
  AUDIO: "audio",
  FRAMES: "frames",
};

function assertCapture(actor: Actor): void {
  if (!roleHasPermission(actor.role, "walkthrough:capture")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to do that.",
    });
  }
}

function storageError(error: unknown): never {
  if (error instanceof StorageLimitError || error instanceof StorageNotConfiguredError) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: error.message });
  }
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "The upload could not be prepared.",
  });
}

export async function enqueueMediaProcessing(payload: {
  organizationId: string;
  mediaAssetId: string;
}): Promise<"queued" | "not_configured"> {
  if (!process.env.TRIGGER_SECRET_KEY) {
    return "not_configured";
  }
  const { tasks } = await import("@trigger.dev/sdk");
  await tasks.trigger(mediaProcessTaskId, payload);
  return "queued";
}

/** How long a queued media job may sit untouched before the review poll queues it again. */
export const processingResumeAfterMs = 90_000;

export function shouldResumeProcessing(input: {
  statuses: readonly string[];
  touchedAt: number;
  now: number;
  staleMs?: number;
}): boolean {
  if (input.statuses.length === 0) {
    return false;
  }
  if (input.statuses.every((status) => status === "SUCCEEDED")) {
    return false;
  }
  if (input.statuses.some((status) => status === "FAILED")) {
    return false;
  }
  return input.now - input.touchedAt >= (input.staleMs ?? processingResumeAfterMs);
}

/**
 * Queues media jobs that never started. Trigger.dev expires a development run when no worker
 * is connected, and `processingEnqueuedAt` would otherwise block a second enqueue.
 */
export async function resumePendingMedia(input: {
  organizationId: string;
  walkthroughId: string;
}): Promise<void> {
  if (!process.env.TRIGGER_SECRET_KEY) {
    return;
  }
  const db = getDb();
  const assets = await db.mediaAsset.findMany({
    where: {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      parentAssetId: null,
    },
    include: { jobs: true },
  });
  const now = Date.now();
  for (const asset of assets) {
    const touchedAt = Math.max(
      asset.processingEnqueuedAt?.getTime() ?? 0,
      ...asset.jobs.map((job) => job.updatedAt.getTime()),
      0,
    );
    if (
      !shouldResumeProcessing({
        statuses: asset.jobs.map((job) => job.status),
        touchedAt,
        now,
      })
    ) {
      continue;
    }
    try {
      const queued = await enqueueMediaProcessing({
        organizationId: input.organizationId,
        mediaAssetId: asset.id,
      });
      if (queued === "queued") {
        await db.mediaAsset.update({
          where: { id: asset.id },
          data: { processingEnqueuedAt: new Date() },
        });
      }
    } catch {
      // The next review poll tries again. The visit stays in preparing media.
    }
  }
}

/** Resets failed checkpoints and queues processing again. */
export async function retryFailedVisitMedia(input: {
  organizationId: string;
  walkthroughId: string;
}): Promise<void> {
  const db = getDb();
  const assets = await db.mediaAsset.findMany({
    where: {
      organizationId: input.organizationId,
      walkthroughId: input.walkthroughId,
      parentAssetId: null,
    },
    include: { jobs: true },
  });
  for (const asset of assets) {
    if (!asset.jobs.some((job) => job.status === "FAILED")) {
      continue;
    }
    await db.processingJob.updateMany({
      where: {
        organizationId: input.organizationId,
        mediaAssetId: asset.id,
        status: "FAILED",
      },
      data: { status: "PENDING", lastError: null },
    });
    await db.mediaAsset.update({
      where: { id: asset.id },
      data: { processingEnqueuedAt: null },
    });
    if (!process.env.TRIGGER_SECRET_KEY) {
      continue;
    }
    try {
      const queued = await enqueueMediaProcessing({
        organizationId: input.organizationId,
        mediaAssetId: asset.id,
      });
      if (queued === "queued") {
        await db.mediaAsset.update({
          where: { id: asset.id },
          data: { processingEnqueuedAt: new Date() },
        });
      }
    } catch {
      // Retry stays available. Jobs are pending and the next poll can queue them.
    }
  }
}

function jobStatus(status: "PENDING" | "SUCCEEDED" | "FAILED"): "pending" | "succeeded" | "failed" {
  if (status === "SUCCEEDED") {
    return "succeeded";
  }
  if (status === "FAILED") {
    return "failed";
  }
  return "pending";
}

export async function readProcessing(actor: Actor, assetId: string): Promise<ProcessingSnapshot> {
  const asset = await getDb().mediaAsset.findFirst({
    where: { id: assetId, organizationId: actor.organizationId },
    include: { jobs: { orderBy: { createdAt: "asc" } } },
  });
  if (!asset) {
    notFound();
  }
  const stages = asset.jobs.map((job) => ({
    stage: enumToStage[job.stage],
    status: jobStatus(job.status),
  }));
  return processingSnapshotSchema.parse({
    assetId: asset.id,
    state: processingState({
      statuses: stages.map((row) => row.status),
      storageConfigured: Boolean(process.env.TRIGGER_SECRET_KEY),
      enqueued: asset.processingEnqueuedAt !== null,
    }),
    stages,
  });
}

export async function ensureProcessing(actor: Actor, assetId: string): Promise<ProcessingSnapshot> {
  assertCapture(actor);
  const db = getDb();
  const asset = await db.mediaAsset.findFirst({
    where: { id: assetId, organizationId: actor.organizationId },
    include: { jobs: true },
  });
  if (!asset) {
    notFound();
  }
  const pendingOrFailed = asset.jobs.some((job) => job.status !== "SUCCEEDED");
  if (pendingOrFailed && !asset.processingEnqueuedAt && process.env.TRIGGER_SECRET_KEY) {
    const queued = await enqueueMediaProcessing({
      organizationId: actor.organizationId,
      mediaAssetId: asset.id,
    });
    if (queued === "queued") {
      await db.mediaAsset.update({
        where: { id: asset.id },
        data: { processingEnqueuedAt: new Date() },
      });
    }
  }
  return readProcessing(actor, assetId);
}

export async function retryProcessing(actor: Actor, assetId: string): Promise<ProcessingSnapshot> {
  assertCapture(actor);
  const db = getDb();
  const asset = await db.mediaAsset.findFirst({
    where: { id: assetId, organizationId: actor.organizationId },
    include: { jobs: true },
  });
  if (!asset) {
    notFound();
  }
  await db.processingJob.updateMany({
    where: {
      organizationId: actor.organizationId,
      mediaAssetId: asset.id,
      status: "FAILED",
    },
    data: { status: "PENDING", lastError: null },
  });
  await db.mediaAsset.update({
    where: { id: asset.id },
    data: { processingEnqueuedAt: null },
  });
  return ensureProcessing(actor, assetId);
}

async function targetForCompleted(upload: {
  id: string;
  mediaAssetId: string | null;
  organizationId: string;
}): Promise<UploadTarget> {
  if (!upload.mediaAssetId) {
    badRequest("The upload is not complete.");
  }
  const asset = await getDb().mediaAsset.findFirst({
    where: { id: upload.mediaAssetId, organizationId: upload.organizationId },
    select: { processingEnqueuedAt: true },
  });
  return uploadTargetSchema.parse({
    uploadId: upload.id,
    status: "completed",
    assetId: upload.mediaAssetId,
    partSize: partSizeBytes,
    parts: [],
    processing: asset?.processingEnqueuedAt ? "queued" : "not_configured",
  });
}

export async function createMediaUpload(actor: Actor, input: UploadCreate): Promise<UploadTarget> {
  assertCapture(actor);
  const db = getDb();
  const walkthrough = await db.walkthrough.findFirst({
    where: { id: input.walkthroughId, organizationId: actor.organizationId },
    select: { id: true },
  });
  if (!walkthrough) {
    notFound();
  }

  if (input.segmentId) {
    const segment = await db.walkthroughSegment.findFirst({
      where: {
        id: input.segmentId,
        organizationId: actor.organizationId,
        walkthroughId: input.walkthroughId,
      },
      select: { kind: true },
    });
    if (!segment) {
      notFound();
    }
    const expected = input.kind === "voice" ? "VOICE" : "VIDEO";
    if (segment.kind !== expected) {
      badRequest("The file type does not match the capture.");
    }
  }

  if (input.captureEntryId) {
    const evidence = await db.evidenceReference.findFirst({
      where: {
        id: input.captureEntryId,
        organizationId: actor.organizationId,
        walkthroughId: input.walkthroughId,
        kind: "PHOTO",
      },
      select: { id: true },
    });
    if (!evidence) {
      notFound();
    }
  }

  const existing = await db.mediaUpload.findUnique({
    where: {
      organizationId_idempotencyKey: {
        organizationId: actor.organizationId,
        idempotencyKey: input.idempotencyKey,
      },
    },
  });
  if (existing) {
    if (existing.organizationId !== actor.organizationId) {
      notFound();
    }
    if (existing.status === "COMPLETED") {
      return targetForCompleted(existing);
    }
    try {
      const storage = getStorageClient();
      const parts = planPartRanges(existing.byteSize);
      const signed = await Promise.all(
        parts.map(async (part) => {
          const target = await storage.presignUploadPart({
            key: existing.objectKey,
            uploadId: existing.multipartUploadId,
            partNumber: part.partNumber,
            expiresInSeconds: uploadUrlSeconds,
          });
          return { partNumber: part.partNumber, url: target.url };
        }),
      );
      return uploadTargetSchema.parse({
        uploadId: existing.id,
        status: "open",
        assetId: existing.mediaAssetId,
        partSize: partSizeBytes,
        parts: signed,
        processing: null,
      });
    } catch (error) {
      storageError(error);
    }
  }

  try {
    assertUploadAllowed(input.contentType, input.byteSize);
  } catch (error) {
    storageError(error);
  }

  const uploadId = createId();
  const objectKey = originalObjectKey({
    organizationId: actor.organizationId,
    walkthroughId: input.walkthroughId,
    uploadId,
  });
  let multipartUploadId = "";
  try {
    const storage = getStorageClient();
    const opened = await storage.createMultipartUpload({
      key: objectKey,
      contentType: input.contentType,
    });
    multipartUploadId = opened.uploadId;
    const parts = planPartRanges(input.byteSize);
    const signed = await Promise.all(
      parts.map(async (part) => {
        const target = await storage.presignUploadPart({
          key: objectKey,
          uploadId: opened.uploadId,
          partNumber: part.partNumber,
          expiresInSeconds: uploadUrlSeconds,
        });
        return { partNumber: part.partNumber, url: target.url };
      }),
    );
    try {
      await db.mediaUpload.create({
        data: {
          id: uploadId,
          organizationId: actor.organizationId,
          walkthroughId: input.walkthroughId,
          segmentId: input.segmentId,
          captureEntryId: input.captureEntryId,
          idempotencyKey: input.idempotencyKey,
          kind: input.kind === "video" ? "VIDEO" : input.kind === "voice" ? "VOICE" : "PHOTO",
          contentType: input.contentType,
          byteSize: input.byteSize,
          objectKey,
          multipartUploadId,
          status: "OPEN",
        },
      });
    } catch (error) {
      await storage.abortMultipartUpload({ key: objectKey, uploadId: multipartUploadId }).catch(() => undefined);
      if (isUniqueViolation(error)) {
        const raced = await db.mediaUpload.findUnique({
          where: {
            organizationId_idempotencyKey: {
              organizationId: actor.organizationId,
              idempotencyKey: input.idempotencyKey,
            },
          },
        });
        if (raced) {
          return createMediaUpload(actor, input);
        }
      }
      throw error;
    }
    return uploadTargetSchema.parse({
      uploadId,
      status: "open",
      assetId: null,
      partSize: partSizeBytes,
      parts: signed,
      processing: null,
    });
  } catch (error) {
    if (error instanceof TRPCError) {
      throw error;
    }
    storageError(error);
  }
}

export async function completeMediaUpload(
  actor: Actor,
  uploadId: string,
  input: UploadComplete,
): Promise<UploadCompleteResult> {
  assertCapture(actor);
  const db = getDb();
  const upload = await db.mediaUpload.findFirst({
    where: { id: uploadId, organizationId: actor.organizationId },
  });
  if (!upload) {
    notFound();
  }
  if (upload.status === "COMPLETED" && upload.mediaAssetId) {
    const completed = await targetForCompleted(upload);
    return uploadCompleteResultSchema.parse({
      assetId: upload.mediaAssetId,
      processing: completed.processing ?? "not_configured",
    });
  }
  if (upload.status !== "OPEN") {
    badRequest("The upload is not open.");
  }

  const expected = planPartRanges(upload.byteSize);
  const received = new Map(input.parts.map((part) => [part.partNumber, part.etag]));
  if (received.size !== expected.length || expected.some((part) => !received.has(part.partNumber))) {
    badRequest("The upload parts do not match the file.");
  }

  let etag = "";
  try {
    const storage = getStorageClient();
    const completed = await storage.completeMultipartUpload({
      key: upload.objectKey,
      uploadId: upload.multipartUploadId,
      parts: input.parts,
    });
    etag = completed.etag;
  } catch (error) {
    storageError(error);
  }

  const assetId = createId();
  const kind: UploadKindName = upload.kind === "VIDEO" ? "video" : upload.kind === "VOICE" ? "voice" : "photo";
  const mediaKind = upload.kind === "VIDEO" ? "VIDEO" : upload.kind === "VOICE" ? "VOICE" : "PHOTO";

  await db.$transaction(async (tx) => {
    await tx.mediaAsset.create({
      data: {
        id: assetId,
        organizationId: actor.organizationId,
        walkthroughId: upload.walkthroughId,
        segmentId: upload.segmentId,
        captureEntryId: upload.captureEntryId,
        kind: mediaKind,
        objectKey: upload.objectKey,
        contentType: upload.contentType,
        byteSize: upload.byteSize,
        multipartEtag: etag,
      },
    });
    for (const stage of stagesForUploadKind[kind]) {
      await tx.processingJob.create({
        data: {
          id: createId(),
          organizationId: actor.organizationId,
          mediaAssetId: assetId,
          stage: stageToEnum[stage],
          status: "PENDING",
        },
      });
    }
    if (upload.captureEntryId) {
      await tx.evidenceReference.updateMany({
        where: {
          id: upload.captureEntryId,
          organizationId: actor.organizationId,
          kind: "PHOTO",
        },
        data: { mediaAssetId: assetId },
      });
    }
    await tx.mediaUpload.update({
      where: { id: upload.id },
      data: { status: "COMPLETED", mediaAssetId: assetId, completedAt: new Date() },
    });
  });

  let processing: "queued" | "not_configured" = "not_configured";
  if (process.env.TRIGGER_SECRET_KEY) {
    try {
      processing = await enqueueMediaProcessing({
        organizationId: actor.organizationId,
        mediaAssetId: assetId,
      });
      if (processing === "queued") {
        await db.mediaAsset.update({
          where: { id: assetId },
          data: { processingEnqueuedAt: new Date() },
        });
      }
    } catch {
      processing = "not_configured";
    }
  }

  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action: "media.upload.complete",
    resourceType: "MediaAsset",
    resourceId: assetId,
  });

  return uploadCompleteResultSchema.parse({ assetId, processing });
}
