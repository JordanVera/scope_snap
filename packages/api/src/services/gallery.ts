import { getDb, type Prisma } from "@scopesnap/db";
import {
  getStorageClient,
  playbackUrlSeconds,
  StorageNotConfiguredError,
  type StorageClient,
} from "@scopesnap/storage";
import type { ProjectGallery } from "@scopesnap/validators";
import { projectGallerySchema } from "@scopesnap/validators";
import type { Actor } from "./records";
import { iso, notFound } from "./records";

type GalleryItem = ProjectGallery["walkthroughs"][number]["items"][number];

function secondsLabel(durationMs: number | null): string | null {
  if (durationMs === null) {
    return null;
  }
  const seconds = Math.max(0, Math.round(durationMs / 1000));
  return `${seconds} seconds`;
}

function quantityText(value: { toString(): string }): string {
  const text = value.toString();
  if (!text.includes(".")) {
    return text;
  }
  return text.replace(/0+$/, "").replace(/\.$/, "");
}

async function sign(
  storage: StorageClient | null,
  objectKey: string | null,
): Promise<string | null> {
  if (!storage || !objectKey) {
    return null;
  }
  const signed = await storage.presignDownload({
    key: objectKey,
    expiresInSeconds: playbackUrlSeconds,
  });
  return signed.url;
}

export async function galleryForProject(
  actor: Actor,
  projectId: string,
): Promise<ProjectGallery> {
  const db = getDb();
  const project = await db.project.findFirst({
    where: { id: projectId, organizationId: actor.organizationId },
    select: { id: true },
  });
  if (!project) {
    notFound();
  }

  return db.$transaction(async (tx) => {
    // Hold a shared visit lock until signing completes; removal holds an exclusive lock.
    const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Walkthrough"
    WHERE "organizationId" = ${actor.organizationId}::uuid AND "projectId" = ${projectId}::uuid
    ORDER BY "id"
    FOR SHARE
  `;
    return renderGallery(
      tx,
      actor.organizationId,
      projectId,
      locked.map(({ id }) => id),
    );
  });
}

async function renderGallery(
  tx: Prisma.TransactionClient,
  organizationId: string,
  projectId: string,
  ids: string[],
) {
  const walkthroughs = await tx.walkthrough.findMany({
    where: { organizationId, projectId, id: { in: ids } },
    orderBy: { startedAt: "desc" },
    include: {
      segments: { orderBy: { createdAt: "asc" } },
      assets: { where: { deletedAt: null } },
      evidence: { orderBy: { createdAt: "asc" } },
      observations: { orderBy: { createdAt: "asc" } },
      measurements: { orderBy: { createdAt: "asc" } },
      areaChanges: { orderBy: { createdAt: "asc" } },
    },
  });

  let storage: StorageClient | null = null;
  try {
    storage = getStorageClient();
  } catch (error) {
    if (!(error instanceof StorageNotConfiguredError)) {
      throw error;
    }
  }

  const rendered = await Promise.all(
    walkthroughs.map(async (walkthrough) => {
      const frames = new Set(
        walkthrough.evidence
          .filter(
            (row) => row.deletedAt === null && row.kind === "FRAME" && row.segmentId,
          )
          .map((row) => `${row.segmentId}:${row.offsetMs ?? ""}`),
      );
      const items: GalleryItem[] = [];

      for (const segment of walkthrough.segments) {
        if (segment.deletedAt) {
          continue;
        }
        const original = walkthrough.assets.find(
          (asset) =>
            asset.segmentId === segment.id &&
            (segment.kind === "VIDEO" ? asset.kind === "VIDEO" : asset.kind === "VOICE"),
        );
        const thumbnail = original
          ? walkthrough.assets.find(
              (asset) =>
                asset.parentAssetId === original.id && asset.kind === "THUMBNAIL",
            )
          : undefined;
        const audio = original
          ? walkthrough.assets.find(
              (asset) => asset.parentAssetId === original.id && asset.kind === "AUDIO",
            )
          : undefined;
        items.push({
          id: segment.id,
          kind: segment.kind === "VIDEO" ? "video" : "voice",
          label: segment.kind === "VIDEO" ? "Video" : "Voice note",
          createdAt: iso(segment.createdAt),
          detail: secondsLabel(segment.durationMs),
          playbackUrl: await sign(storage, original?.objectKey ?? null),
          thumbnailUrl: await sign(storage, thumbnail?.objectKey ?? null),
          audioUrl: await sign(storage, audio?.objectKey ?? null),
        });
      }

      for (const evidence of walkthrough.evidence) {
        if (evidence.deletedAt) {
          continue;
        }
        if (evidence.kind === "BOOKMARK") {
          const key = `${evidence.segmentId}:${evidence.offsetMs ?? ""}`;
          if (frames.has(key)) {
            continue;
          }
          items.push({
            id: evidence.id,
            kind: "bookmark",
            label: "Bookmark",
            createdAt: iso(evidence.createdAt),
            detail: "A photo was not taken.",
            playbackUrl: null,
            thumbnailUrl: null,
            audioUrl: null,
          });
          continue;
        }
        const asset = evidence.mediaAssetId
          ? walkthrough.assets.find((row) => row.id === evidence.mediaAssetId)
          : undefined;
        const thumbnail = asset
          ? walkthrough.assets.find(
              (row) => row.parentAssetId === asset.id && row.kind === "THUMBNAIL",
            )
          : undefined;
        items.push({
          id: evidence.id,
          kind: evidence.kind === "FRAME" ? "frame" : "photo",
          label: evidence.kind === "FRAME" ? "Frame" : "Photo",
          createdAt: iso(evidence.createdAt),
          detail: null,
          playbackUrl: await sign(storage, asset?.objectKey ?? null),
          thumbnailUrl: await sign(
            storage,
            thumbnail?.objectKey ?? asset?.objectKey ?? null,
          ),
          audioUrl: null,
        });
      }

      for (const observation of walkthrough.observations) {
        items.push({
          id: observation.id,
          kind: "note",
          label: "Note",
          createdAt: iso(observation.createdAt),
          detail: observation.body,
          playbackUrl: null,
          thumbnailUrl: null,
          audioUrl: null,
        });
      }

      for (const measurement of walkthrough.measurements) {
        items.push({
          id: measurement.id,
          kind: "measurement",
          label: "Measurement",
          createdAt: iso(measurement.createdAt),
          detail: `${quantityText(measurement.quantity)} ${measurement.unit}`,
          playbackUrl: null,
          thumbnailUrl: null,
          audioUrl: null,
        });
      }

      for (const change of walkthrough.areaChanges) {
        items.push({
          id: change.id,
          kind: "room",
          label: "Room",
          createdAt: iso(change.createdAt),
          detail: change.label,
          playbackUrl: null,
          thumbnailUrl: null,
          audioUrl: null,
        });
      }

      items.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
      return {
        id: walkthrough.id,
        status:
          walkthrough.status === "RECORDING"
            ? ("recording" as const)
            : ("review" as const),
        startedAt: iso(walkthrough.startedAt),
        endedAt: walkthrough.endedAt ? iso(walkthrough.endedAt) : null,
        interrupted: walkthrough.interrupted,
        uploadsCompletedAt: walkthrough.uploadsCompletedAt
          ? iso(walkthrough.uploadsCompletedAt)
          : null,
        evidenceRevision: walkthrough.evidenceRevision,
        processedEvidenceRevision: walkthrough.processedEvidenceRevision,
        deletedEvidence: [
          ...walkthrough.segments.flatMap((row) =>
            row.deletedAt && row.kind === "VIDEO"
              ? [{ id: row.id, kind: "video" as const }]
              : [],
          ),
          ...walkthrough.evidence.flatMap((row) =>
            row.deletedAt && row.kind === "PHOTO"
              ? [{ id: row.id, kind: "photo" as const }]
              : [],
          ),
        ],
        items,
      };
    }),
  );

  return projectGallerySchema.parse({
    storageConfigured: storage !== null,
    processingConfigured: Boolean(process.env.TRIGGER_SECRET_KEY),
    walkthroughs: rendered,
  });
}
