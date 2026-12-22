import { getDb, type Prisma } from "@scopesnap/db";
import { createId } from "@scopesnap/domain";
import { derivedObjectKey, getStorageClient, uploadUrlSeconds } from "@scopesnap/storage";
import { logPipeline } from "./pipeline-log";

type Tx = Prisma.TransactionClient;
type Visit = { organizationId: string; walkthroughId: string };
type ObjectWrite = Visit & {
  objectKey: string;
  sourceAssetId?: string;
  multipart: boolean;
};

// Renewed tickets are blocked after retirement. Allow already-issued multipart part URLs
// and any R2 request with an ambiguous timeout to settle before the final sweep.
export const storageSettleMs = (uploadUrlSeconds + 5 * 60) * 1000;
export const mediaWriteTransactionOptions = { timeout: 40_000, maxWait: 5_000 };

/** Call before reading or mutating evidence in a write transaction. */
export async function lockWalkthrough(tx: Tx, input: Visit): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Walkthrough"
    WHERE "id" = ${input.walkthroughId}::uuid AND "organizationId" = ${input.organizationId}::uuid
    FOR UPDATE
  `;
  return rows.length !== 0;
}

/**
 * Register the key before contacting R2. If the process crashes or the transaction
 * rolls back after a remote write, the scheduled sweeper can still find the bytes.
 */
export async function planObjectWrite(input: ObjectWrite) {
  const finalSweepAt = new Date(Date.now() + storageSettleMs);
  await getDb().mediaStorageCleanup.create({
    data: { ...input, runAfter: finalSweepAt, finalSweepAt },
  });
}

export async function scheduleObjectPurges(
  tx: Tx,
  visit: Visit,
  objects: ReadonlyMap<string, boolean>,
  now: Date,
) {
  const finalSweepAt = new Date(now.getTime() + storageSettleMs);
  await tx.mediaStorageCleanup.updateMany({
    where: { ...visit, objectKey: { in: [...objects.keys()] } },
    data: { runAfter: now, finalSweepAt },
  });
  await tx.mediaStorageCleanup.createMany({
    data: [...objects].map(([objectKey, multipart]) => ({
      ...visit,
      objectKey,
      multipart,
      runAfter: now,
      finalSweepAt,
    })),
    skipDuplicates: true,
  });
}

/** Called eagerly on removal/replay and periodically by the production worker. */
export async function purgeRetiredEvidence(
  visit?: Visit,
  now = new Date(),
): Promise<void> {
  const db = getDb();
  const pending = await db.mediaStorageCleanup.findMany({
    where: { ...visit, runAfter: { lte: now } },
    orderBy: { runAfter: "asc" },
    take: visit ? 12 : 100,
  });
  if (!pending.length) {
    return;
  }
  const storage = getStorageClient();
  let failures = 0;
  for (let start = 0; start < pending.length; start += 8) {
    await Promise.all(
      pending.slice(start, start + 8).map(async (row) => {
        try {
          await db.$transaction(async (tx) => {
            // A delayed writer or another sweeper might have already consumed the intent.
            const [current] = await tx.$queryRaw<
              { multipart: boolean; finalSweepAt: Date }[]
            >`
            SELECT "multipart", "finalSweepAt" FROM "MediaStorageCleanup"
            WHERE "objectKey" = ${row.objectKey} AND "runAfter" <= ${now}
            FOR UPDATE
          `;
            if (!current) {
              return;
            }
            await storage.purgeObject({
              key: row.objectKey,
              multipart: current.multipart,
            });
            if (current.finalSweepAt <= now) {
              await tx.mediaStorageCleanup.delete({
                where: { objectKey: row.objectKey },
              });
            } else {
              await tx.mediaStorageCleanup.update({
                where: { objectKey: row.objectKey },
                data: { runAfter: current.finalSweepAt },
              });
            }
          }, mediaWriteTransactionOptions);
        } catch {
          failures++;
          // Back off without discarding the intent or delaying newer operations.
          await db.mediaStorageCleanup.updateMany({
            where: { objectKey: row.objectKey, runAfter: row.runAfter },
            data: { runAfter: new Date(now.getTime() + 60_000) },
          });
        }
      }),
    );
  }
  if (failures) {
    logPipeline(
      "media.purge.retry",
      {
        ...visit,
        failedCount: failures,
      },
      "warn",
    );
  }
}

/** A writer holds this cleanup row through the remote write and its DB commit. */
export async function lockObjectWrite(tx: Tx, objectKey: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ objectKey: string }[]>`
    SELECT "objectKey" FROM "MediaStorageCleanup" WHERE "objectKey" = ${objectKey} FOR UPDATE
  `;
  return rows.length !== 0;
}

export async function persistMediaDerivative(
  input: Visit & {
    parentAssetId: string;
    segmentId: string | null;
    kind: "THUMBNAIL" | "AUDIO" | "FRAME";
    contentType: string;
    filePath: string;
    frame?: { offsetMs: number; createdAt?: Date };
  },
): Promise<{ id: string; objectKey: string; created: boolean } | null> {
  const db = getDb();
  const {
    organizationId,
    walkthroughId,
    parentAssetId,
    segmentId,
    kind,
    contentType,
    frame,
  } = input;
  const visit = { organizationId, walkthroughId };
  const assetId = createId();
  const objectKey = derivedObjectKey({ ...visit, assetId });
  await planObjectWrite({
    ...visit,
    objectKey,
    sourceAssetId: parentAssetId,
    multipart: false,
  });

  return db.$transaction(async (tx) => {
    if (!(await lockWalkthrough(tx, visit)) || !(await lockObjectWrite(tx, objectKey))) {
      return null;
    }
    const active = await tx.mediaAsset.findFirst({
      where: { ...visit, id: parentAssetId, deletedAt: null },
      select: { id: true },
    });
    const existing =
      active &&
      (frame
        ? await tx.evidenceReference
            .findFirst({
              where: {
                ...visit,
                segmentId,
                kind: "FRAME",
                offsetMs: frame.offsetMs,
                deletedAt: null,
              },
              select: { mediaAsset: { select: { id: true, objectKey: true } } },
            })
            .then((evidence) => evidence?.mediaAsset)
        : await tx.mediaAsset.findFirst({
            where: { ...visit, parentAssetId, kind, contentType, deletedAt: null },
            select: { id: true, objectKey: true },
          }));
    if (!active || existing) {
      await tx.mediaStorageCleanup.delete({ where: { objectKey } });
      return existing ? { ...existing, created: false } : null;
    }
    const uploaded = await getStorageClient().uploadFile({
      key: objectKey,
      contentType,
      filePath: input.filePath,
    });
    await tx.mediaAsset.create({
      data: {
        ...visit,
        id: assetId,
        segmentId,
        parentAssetId,
        kind,
        objectKey,
        contentType,
        byteSize: uploaded.byteSize,
        checksumSha256: uploaded.sha256,
      },
    });
    if (frame) {
      await tx.evidenceReference.create({
        data: {
          ...visit,
          id: createId(),
          segmentId,
          mediaAssetId: assetId,
          kind: "FRAME",
          ...frame,
        },
      });
    }
    await tx.mediaStorageCleanup.delete({ where: { objectKey } });
    return { id: assetId, objectKey, created: true };
  }, mediaWriteTransactionOptions);
}
