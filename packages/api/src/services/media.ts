import { createId } from "@scopesnap/domain";
import { roleHasPermission } from "@scopesnap/auth";
import { getDb, type Prisma } from "@scopesnap/db";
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
import {
  processingSnapshotSchema,
  uploadCompleteResultSchema,
  uploadTargetSchema,
} from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import {
  lockObjectWrite,
  lockWalkthrough,
  mediaWriteTransactionOptions,
  planObjectWrite,
} from "./evidence-storage";
import type { Actor } from "./records";
import { badRequest, isUniqueViolation, notFound } from "./records";

const stageToEnum = {
  probe: "PROBE",
  thumbnail: "THUMBNAIL",
  audio: "AUDIO",
  frames: "FRAMES",
} as const;

const enumToStage: Record<
  (typeof stageToEnum)[ProcessingStageName],
  ProcessingStageName
> = {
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
      deletedAt: null,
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
        await db.mediaAsset.updateMany({
          where: { id: asset.id, deletedAt: null },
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
      deletedAt: null,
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
    await db.mediaAsset.updateMany({
      where: { id: asset.id, deletedAt: null },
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
        await db.mediaAsset.updateMany({
          where: { id: asset.id, deletedAt: null },
          data: { processingEnqueuedAt: new Date() },
        });
      }
    } catch {
      // Retry stays available. Jobs are pending and the next poll can queue them.
    }
  }
}

function jobStatus(
  status: "PENDING" | "SUCCEEDED" | "FAILED",
): "pending" | "succeeded" | "failed" {
  if (status === "SUCCEEDED") {
    return "succeeded";
  }
  if (status === "FAILED") {
    return "failed";
  }
  return "pending";
}

export async function readProcessing(
  actor: Actor,
  assetId: string,
): Promise<ProcessingSnapshot> {
  const asset = await getDb().mediaAsset.findFirst({
    where: { id: assetId, organizationId: actor.organizationId, deletedAt: null },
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

export async function ensureProcessing(
  actor: Actor,
  assetId: string,
): Promise<ProcessingSnapshot> {
  assertCapture(actor);
  const db = getDb();
  const asset = await db.mediaAsset.findFirst({
    where: { id: assetId, organizationId: actor.organizationId, deletedAt: null },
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
      await db.mediaAsset.updateMany({
        where: { id: asset.id, deletedAt: null },
        data: { processingEnqueuedAt: new Date() },
      });
    }
  }
  return readProcessing(actor, assetId);
}

export async function retryProcessing(
  actor: Actor,
  assetId: string,
): Promise<ProcessingSnapshot> {
  assertCapture(actor);
  const db = getDb();
  const asset = await db.mediaAsset.findFirst({
    where: { id: assetId, organizationId: actor.organizationId, deletedAt: null },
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
  await db.mediaAsset.updateMany({
    where: { id: asset.id, deletedAt: null },
    data: { processingEnqueuedAt: null },
  });
  return ensureProcessing(actor, assetId);
}

async function targetForCompleted(
  tx: Prisma.TransactionClient,
  upload: {
    id: string;
    mediaAssetId: string | null;
    organizationId: string;
  },
): Promise<UploadTarget> {
  if (!upload.mediaAssetId) {
    badRequest("The upload is not complete.");
  }
  const asset = await tx.mediaAsset.findFirst({
    where: {
      id: upload.mediaAssetId,
      organizationId: upload.organizationId,
      deletedAt: null,
    },
    select: { processingEnqueuedAt: true },
  });
  if (!asset) {
    notFound();
  }
  return uploadTargetSchema.parse({
    uploadId: upload.id,
    status: "completed",
    assetId: upload.mediaAssetId,
    partSize: partSizeBytes,
    parts: [],
    processing: asset.processingEnqueuedAt ? "queued" : "not_configured",
  });
}

async function assertActiveCapture(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: {
    walkthroughId: string;
    segmentId: string | null;
    captureEntryId: string | null;
  },
  kind: "VIDEO" | "VOICE" | "PHOTO",
) {
  if (input.segmentId) {
    const segment = await tx.walkthroughSegment.findFirst({
      where: {
        id: input.segmentId,
        organizationId,
        walkthroughId: input.walkthroughId,
        deletedAt: null,
      },
      select: { kind: true },
    });
    if (!segment) {
      notFound();
    }
    if (kind !== "PHOTO" && segment.kind !== kind) {
      badRequest("The file type does not match the capture.");
    }
  }

  if (input.captureEntryId) {
    const evidence = await tx.evidenceReference.findFirst({
      where: {
        id: input.captureEntryId,
        organizationId,
        walkthroughId: input.walkthroughId,
        kind: "PHOTO",
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!evidence) {
      notFound();
    }
  }
}

async function targetForOpen(upload: {
  id: string;
  objectKey: string;
  multipartUploadId: string;
  byteSize: number;
}): Promise<UploadTarget> {
  const storage = getStorageClient();
  const parts = await Promise.all(
    planPartRanges(upload.byteSize).map(async ({ partNumber }) => {
      const target = await storage.presignUploadPart({
        key: upload.objectKey,
        uploadId: upload.multipartUploadId,
        partNumber,
        expiresInSeconds: uploadUrlSeconds,
      });
      return { partNumber, url: target.url };
    }),
  );
  return uploadTargetSchema.parse({
    uploadId: upload.id,
    status: "open",
    assetId: null,
    partSize: partSizeBytes,
    parts,
    processing: null,
  });
}

export async function createMediaUpload(
  actor: Actor,
  input: UploadCreate,
): Promise<UploadTarget> {
  assertCapture(actor);
  const db = getDb();
  const visit = {
    organizationId: actor.organizationId,
    walkthroughId: input.walkthroughId,
  };
  const kind =
    input.kind === "video" ? "VIDEO" : input.kind === "voice" ? "VOICE" : "PHOTO";
  await assertActiveCapture(db, visit.organizationId, input, kind);
  const uploadId = createId();
  const objectKey = originalObjectKey({ ...visit, uploadId });
  try {
    assertUploadAllowed(input.contentType, input.byteSize);
    await planObjectWrite({ ...visit, objectKey, multipart: true });
    return await db.$transaction(async (tx) => {
      if (
        !(await lockWalkthrough(tx, visit)) ||
        !(await lockObjectWrite(tx, objectKey))
      ) {
        notFound();
      }
      await assertActiveCapture(tx, visit.organizationId, input, kind);
      const existing = await tx.mediaUpload.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: visit.organizationId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (existing) {
        if (
          existing.walkthroughId !== visit.walkthroughId ||
          existing.segmentId !== input.segmentId ||
          existing.captureEntryId !== input.captureEntryId ||
          existing.kind !== kind
        ) {
          badRequest("That idempotency key was already used.");
        }
        if (existing.status === "ABANDONED") {
          notFound();
        }
        await tx.mediaStorageCleanup.delete({ where: { objectKey } });
        return existing.status === "COMPLETED"
          ? targetForCompleted(tx, existing)
          : targetForOpen(existing);
      }
      const opened = await getStorageClient().createMultipartUpload({
        key: objectKey,
        contentType: input.contentType,
      });
      const upload = await tx.mediaUpload.create({
        data: {
          ...visit,
          id: uploadId,
          segmentId: input.segmentId,
          captureEntryId: input.captureEntryId,
          idempotencyKey: input.idempotencyKey,
          kind,
          contentType: input.contentType,
          byteSize: input.byteSize,
          objectKey,
          multipartUploadId: opened.uploadId,
          status: "OPEN",
        },
      });
      await tx.mediaStorageCleanup.delete({ where: { objectKey } });
      return targetForOpen(upload);
    }, mediaWriteTransactionOptions);
  } catch (error) {
    if (error instanceof TRPCError) {
      throw error;
    }
    if (isUniqueViolation(error)) {
      return createMediaUpload(actor, input);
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
  const found = await db.mediaUpload.findFirst({
    where: { id: uploadId, organizationId: actor.organizationId },
    select: { walkthroughId: true },
  });
  if (!found) {
    notFound();
  }
  const visit = {
    organizationId: actor.organizationId,
    walkthroughId: found.walkthroughId,
  };
  const outcome = await db.$transaction(async (tx) => {
    if (!(await lockWalkthrough(tx, visit))) {
      notFound();
    }
    const upload = await tx.mediaUpload.findFirst({
      where: { id: uploadId, ...visit },
    });
    if (!upload || upload.status === "ABANDONED") {
      notFound();
    }
    await assertActiveCapture(tx, visit.organizationId, upload, upload.kind);
    if (upload.status === "COMPLETED" && upload.mediaAssetId) {
      const completed = await targetForCompleted(tx, upload);
      return {
        assetId: upload.mediaAssetId,
        replayed: true,
        processing: completed.processing ?? "not_configured",
      } as const;
    }
    if (upload.status !== "OPEN") {
      badRequest("The upload is not open.");
    }

    const expected = planPartRanges(upload.byteSize);
    const received = new Map(input.parts.map((part) => [part.partNumber, part.etag]));
    if (
      received.size !== expected.length ||
      expected.some((part) => !received.has(part.partNumber))
    ) {
      badRequest("The upload parts do not match the file.");
    }

    let etag = "";
    try {
      const completed = await getStorageClient().completeMultipartUpload({
        key: upload.objectKey,
        uploadId: upload.multipartUploadId,
        parts: input.parts,
      });
      etag = completed.etag;
    } catch (error) {
      storageError(error);
    }

    const assetId = createId();
    const kind: UploadKindName =
      upload.kind === "VIDEO" ? "video" : upload.kind === "VOICE" ? "voice" : "photo";
    await tx.mediaAsset.create({
      data: {
        id: assetId,
        organizationId: actor.organizationId,
        walkthroughId: upload.walkthroughId,
        segmentId: upload.segmentId,
        captureEntryId: upload.captureEntryId,
        kind: upload.kind,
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
          deletedAt: null,
        },
        data: { mediaAssetId: assetId },
      });
    }
    await tx.mediaUpload.update({
      where: { id: upload.id },
      data: { status: "COMPLETED", mediaAssetId: assetId, completedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        id: createId(),
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "media.upload.complete",
        resourceType: "MediaAsset",
        resourceId: assetId,
      },
    });
    return { assetId, replayed: false } as const;
  }, mediaWriteTransactionOptions);

  const { assetId } = outcome;
  if (outcome.replayed) {
    return uploadCompleteResultSchema.parse({ assetId, processing: outcome.processing });
  }

  let processing: "queued" | "not_configured" = "not_configured";
  if (process.env.TRIGGER_SECRET_KEY) {
    try {
      processing = await enqueueMediaProcessing({
        organizationId: actor.organizationId,
        mediaAssetId: assetId,
      });
      if (processing === "queued") {
        await db.mediaAsset.updateMany({
          where: { id: assetId, deletedAt: null },
          data: { processingEnqueuedAt: new Date() },
        });
      }
    } catch {
      processing = "not_configured";
    }
  }

  return uploadCompleteResultSchema.parse({ assetId, processing });
}
