export const partSizeBytes = 8 * 1024 * 1024;
export const uploadUrlSeconds = 15 * 60;
export const playbackUrlSeconds = 10 * 60;
export const maxSyncAttempts = 8;

export const storageNotConfiguredMessage = "Object storage is not configured.";
export const processingNotConfiguredMessage = "Media processing is not configured.";
export const mediaProcessTaskId = "media.process";

const gibibyte = 1024 * 1024 * 1024;

/** Server-enforced upload limits. The phone cannot raise them. */
export const uploadLimits = {
  "video/mp4": gibibyte,
  "audio/mp4": 100 * 1024 * 1024,
  "image/jpeg": 30 * 1024 * 1024,
} as const;

export type UploadContentType = keyof typeof uploadLimits;

export class StorageLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageLimitError";
  }
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super(storageNotConfiguredMessage);
    this.name = "StorageNotConfiguredError";
  }
}

export function isUploadContentType(value: string): value is UploadContentType {
  return value in uploadLimits;
}

export function assertUploadAllowed(contentType: string, byteSize: number): void {
  if (!isUploadContentType(contentType)) {
    throw new StorageLimitError("That file type is not allowed.");
  }
  if (!Number.isSafeInteger(byteSize) || byteSize < 1) {
    throw new StorageLimitError("The file is empty.");
  }
  if (byteSize > uploadLimits[contentType]) {
    throw new StorageLimitError("The file is larger than the upload limit.");
  }
}

export type PartRange = {
  partNumber: number;
  start: number;
  end: number;
};

export function planPartRanges(byteSize: number): PartRange[] {
  if (!Number.isSafeInteger(byteSize) || byteSize < 1) {
    throw new StorageLimitError("The file is empty.");
  }
  const parts: PartRange[] = [];
  let start = 0;
  let partNumber = 1;
  while (start < byteSize) {
    const end = Math.min(start + partSizeBytes, byteSize);
    parts.push({ partNumber, start, end });
    start = end;
    partNumber += 1;
  }
  return parts;
}

export function originalObjectKey(input: {
  organizationId: string;
  walkthroughId: string;
  uploadId: string;
}): string {
  return `orgs/${input.organizationId}/walkthroughs/${input.walkthroughId}/originals/${input.uploadId}`;
}

export function derivedObjectKey(input: {
  organizationId: string;
  walkthroughId: string;
  assetId: string;
}): string {
  return `orgs/${input.organizationId}/walkthroughs/${input.walkthroughId}/derived/${input.assetId}`;
}

export const stagesForUploadKind = {
  video: ["probe", "thumbnail", "audio", "frames"],
  voice: ["probe", "audio"],
  photo: ["probe", "thumbnail"],
} as const;

export type UploadKindName = keyof typeof stagesForUploadKind;
export type ProcessingStageName = (typeof stagesForUploadKind)["video"][number];

/** A succeeded checkpoint is not run again. Pending and failed stages still run. */
export function stageAction(status: "pending" | "succeeded" | "failed"): "skip" | "run" {
  return status === "succeeded" ? "skip" : "run";
}

export function processingState(input: {
  statuses: readonly ("pending" | "succeeded" | "failed")[];
  storageConfigured: boolean;
  enqueued: boolean;
}): "not_configured" | "queued" | "running" | "ready" | "failed" {
  if (input.statuses.length === 0) {
    return input.storageConfigured ? "running" : "not_configured";
  }
  if (input.statuses.every((status) => status === "succeeded")) {
    return "ready";
  }
  if (input.statuses.some((status) => status === "failed")) {
    return "failed";
  }
  if (!input.enqueued) {
    return "not_configured";
  }
  return "running";
}
