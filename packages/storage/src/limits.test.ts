import { describe, expect, it } from "vitest";
import { createFakeStorage } from "./fake";
import {
  assertUploadAllowed,
  planPartRanges,
  playbackUrlSeconds,
  processingState,
  stageAction,
  StorageLimitError,
  uploadUrlSeconds,
} from "./limits";

describe("upload limits", () => {
  it("rejects an empty file and a type the server does not allow", () => {
    expect(() => assertUploadAllowed("video/mp4", 0)).toThrow(StorageLimitError);
    expect(() => assertUploadAllowed("image/gif", 10)).toThrow(StorageLimitError);
    expect(() => assertUploadAllowed("video/mp4", 1024 * 1024 * 1024 + 1)).toThrow(StorageLimitError);
  });

  it("splits a file larger than one part into ranges", () => {
    const parts = planPartRanges(8 * 1024 * 1024 + 1);
    expect(parts).toHaveLength(2);
    expect(parts[0]).toEqual({ partNumber: 1, start: 0, end: 8 * 1024 * 1024 });
    expect(parts[1]?.partNumber).toBe(2);
    expect(parts[1]?.end).toBe(8 * 1024 * 1024 + 1);
  });
});

describe("fake storage", () => {
  it("is named fake and expires part URLs after fifteen minutes", async () => {
    const storage = createFakeStorage();
    expect(storage.name).toBe("fake");
    const opened = await storage.createMultipartUpload({
      key: "orgs/company/walkthroughs/walk/originals/upload",
      contentType: "video/mp4",
    });
    const signed = await storage.presignUploadPart({
      key: "orgs/company/walkthroughs/walk/originals/upload",
      uploadId: opened.uploadId,
      partNumber: 1,
      expiresInSeconds: uploadUrlSeconds,
    });
    const expiresAt = new URL(signed.url).searchParams.get("exp");
    expect(expiresAt).toBe(signed.expiresAt);
    const remainingMs = Date.parse(signed.expiresAt) - Date.now();
    expect(remainingMs).toBeGreaterThan(14 * 60 * 1000);
    expect(remainingMs).toBeLessThanOrEqual(uploadUrlSeconds * 1000);

    const download = await storage.presignDownload({
      key: "missing",
      expiresInSeconds: playbackUrlSeconds,
    }).then(
      () => null,
      () => "missing",
    );
    expect(download).toBe("missing");
  });
});

describe("processing checkpoints", () => {
  it("skips a stage that already succeeded", () => {
    expect(stageAction("succeeded")).toBe("skip");
    expect(stageAction("pending")).toBe("run");
    expect(stageAction("failed")).toBe("run");
  });

  it("stays not configured until a worker is enqueued", () => {
    expect(
      processingState({
        statuses: ["pending", "pending"],
        storageConfigured: true,
        enqueued: false,
      }),
    ).toBe("not_configured");
    expect(
      processingState({
        statuses: ["succeeded", "pending"],
        storageConfigured: true,
        enqueued: true,
      }),
    ).toBe("running");
    expect(
      processingState({
        statuses: ["succeeded", "failed"],
        storageConfigured: true,
        enqueued: true,
      }),
    ).toBe("failed");
    expect(
      processingState({
        statuses: ["succeeded", "succeeded"],
        storageConfigured: false,
        enqueued: false,
      }),
    ).toBe("ready");
  });
});
