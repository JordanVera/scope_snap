import { z } from "zod";
import { idSchema } from "./commercial";

const isoDateTimeSchema = z.iso.datetime();
const decimalStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, "Expected a base-10 decimal string");

const idempotencyKeySchema = z.string().trim().min(1).max(200);
const versionSchema = z.number().int().min(1).max(1_000_000);
const measurementUnitSchema = z.enum(["ft", "in", "sq ft", "m", "count"]);

const identity = {
  idempotencyKey: idempotencyKeySchema,
  entityId: idSchema,
};

const optionalAddressPart = z.string().trim().max(200).optional();

export const syncPushSchema = z.discriminatedUnion("operationType", [
  z.object({
    operationType: z.literal("project.draft"),
    ...identity,
    customerId: idSchema,
    propertyId: idSchema,
    name: z.string().trim().min(1).max(200),
    line1: optionalAddressPart,
    city: optionalAddressPart,
    region: optionalAddressPart,
    postalCode: optionalAddressPart,
  }),
  z.object({
    operationType: z.literal("property.address"),
    ...identity,
    projectId: idSchema,
    name: z.string().trim().min(1).max(200),
    line1: z.string().trim().max(200),
    city: z.string().trim().max(200),
    region: z.string().trim().max(200),
    postalCode: z.string().trim().max(200),
  }),
  z.object({
    operationType: z.literal("area.local"),
    ...identity,
    projectId: idSchema,
    name: z.string().trim().min(1).max(200),
  }),
  z.object({
    operationType: z.literal("walkthrough.start"),
    ...identity,
    projectId: idSchema,
    startedAt: isoDateTimeSchema,
  }),
  z.object({
    operationType: z.literal("walkthrough.review"),
    ...identity,
    endedAt: isoDateTimeSchema,
    interrupted: z.boolean(),
  }),
  z.object({
    operationType: z.literal("segment.video"),
    ...identity,
    walkthroughId: idSchema,
    durationMs: z.number().int().nonnegative().nullable(),
    startedAt: isoDateTimeSchema,
  }),
  z.object({
    operationType: z.literal("segment.voice"),
    ...identity,
    walkthroughId: idSchema,
    durationMs: z.number().int().nonnegative().nullable(),
    startedAt: isoDateTimeSchema,
  }),
  z.object({
    operationType: z.literal("entry.note"),
    ...identity,
    walkthroughId: idSchema,
    areaId: idSchema.nullable(),
    text: z.string().trim().min(1).max(4000),
    version: versionSchema,
    createdAt: isoDateTimeSchema,
  }),
  z.object({
    operationType: z.literal("entry.measurement"),
    ...identity,
    walkthroughId: idSchema,
    areaId: idSchema.nullable(),
    quantity: decimalStringSchema,
    unit: measurementUnitSchema,
    version: versionSchema,
    createdAt: isoDateTimeSchema,
  }),
  z.object({
    operationType: z.literal("entry.room"),
    ...identity,
    walkthroughId: idSchema,
    areaId: idSchema,
    label: z.string().trim().min(1).max(200),
    createdAt: isoDateTimeSchema,
  }),
  z.object({
    operationType: z.literal("entry.bookmark"),
    ...identity,
    walkthroughId: idSchema,
    segmentId: idSchema,
    offsetMs: z.number().int().nonnegative(),
    createdAt: isoDateTimeSchema,
  }),
  z.object({
    operationType: z.literal("entry.photo"),
    ...identity,
    walkthroughId: idSchema,
    areaId: idSchema.nullable(),
    createdAt: isoDateTimeSchema,
  }),
]);

export const syncResultSchema = z.object({
  entityId: idSchema,
  operationType: z.string(),
  idempotencyKey: idempotencyKeySchema,
});

export const uploadCreateSchema = z
  .object({
    idempotencyKey: idempotencyKeySchema,
    walkthroughId: idSchema,
    segmentId: idSchema.nullable(),
    captureEntryId: idSchema.nullable(),
    kind: z.enum(["video", "voice", "photo"]),
    contentType: z.enum(["video/mp4", "audio/mp4", "image/jpeg"]),
    byteSize: z.number().int().positive(),
  })
  .superRefine((value, context) => {
    const expected =
      value.kind === "video" ? "video/mp4" : value.kind === "voice" ? "audio/mp4" : "image/jpeg";
    if (value.contentType !== expected) {
      context.addIssue({ code: "custom", message: "The file type does not match the capture." });
    }
    if (value.kind === "photo" && !value.captureEntryId) {
      context.addIssue({ code: "custom", message: "A photo upload needs the photo id." });
    }
    if (value.kind !== "photo" && !value.segmentId) {
      context.addIssue({ code: "custom", message: "A recording upload needs the segment id." });
    }
    if (value.kind === "photo" ? value.segmentId !== null : value.captureEntryId !== null) {
      context.addIssue({ code: "custom", message: "The upload can only belong to one capture." });
    }
  });

export const uploadPartSchema = z.object({
  partNumber: z.number().int().min(1).max(10_000),
  url: z.url(),
});

export const uploadTargetSchema = z.object({
  uploadId: idSchema,
  status: z.enum(["open", "completed"]),
  assetId: idSchema.nullable(),
  partSize: z.number().int().positive(),
  parts: z.array(uploadPartSchema),
  processing: z.enum(["queued", "not_configured"]).nullable(),
});

export const uploadCompleteSchema = z.object({
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10_000),
        etag: z.string().trim().min(1).max(200),
      }),
    )
    .min(1)
    .max(10_000),
});

export const uploadCompleteResultSchema = z.object({
  assetId: idSchema,
  processing: z.enum(["queued", "not_configured"]),
});

export const processingSnapshotSchema = z.object({
  assetId: idSchema,
  state: z.enum(["not_configured", "queued", "running", "ready", "failed"]),
  stages: z.array(
    z.object({
      stage: z.enum(["probe", "thumbnail", "audio", "frames"]),
      status: z.enum(["pending", "succeeded", "failed"]),
    }),
  ),
});

export const galleryItemSchema = z.object({
  id: idSchema,
  kind: z.enum(["video", "voice", "photo", "bookmark", "frame", "note", "measurement", "room"]),
  label: z.string(),
  createdAt: isoDateTimeSchema,
  detail: z.string().nullable(),
  playbackUrl: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
});

const evidenceRevisionSchema = z.number().int().nonnegative();
export const removableEvidenceSchema = z.object({
  id: idSchema,
  kind: z.enum(["video", "photo"]),
});
export const removeEvidenceSchema = z.object({
  walkthroughId: idSchema,
  items: z.array(removableEvidenceSchema).min(1).max(500),
});
export const removeEvidenceResultSchema = z.object({ evidenceRevision: evidenceRevisionSchema });

export const projectGallerySchema = z.object({
  storageConfigured: z.boolean(),
  processingConfigured: z.boolean(),
  walkthroughs: z.array(
    z.object({
      id: idSchema,
      status: z.enum(["recording", "review"]),
      startedAt: isoDateTimeSchema,
      endedAt: isoDateTimeSchema.nullable(),
      interrupted: z.boolean(),
      uploadsCompletedAt: isoDateTimeSchema.nullable(),
      evidenceRevision: evidenceRevisionSchema,
      processedEvidenceRevision: evidenceRevisionSchema,
      deletedEvidence: z.array(removableEvidenceSchema),
      items: z.array(galleryItemSchema),
    }),
  ),
});

export type SyncPush = z.infer<typeof syncPushSchema>;
export type SyncResult = z.infer<typeof syncResultSchema>;
export type UploadCreate = z.infer<typeof uploadCreateSchema>;
export type UploadTarget = z.infer<typeof uploadTargetSchema>;
export type UploadComplete = z.infer<typeof uploadCompleteSchema>;
export type UploadCompleteResult = z.infer<typeof uploadCompleteResultSchema>;
export type ProcessingSnapshot = z.infer<typeof processingSnapshotSchema>;
export type ProjectGallery = z.infer<typeof projectGallerySchema>;
export type RemoveEvidence = z.infer<typeof removeEvidenceSchema>;
export type RemoveEvidenceResult = z.infer<typeof removeEvidenceResultSchema>;
