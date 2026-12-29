import { describe, expect, it } from "vitest";
import { stageAction, stagesForUploadKind } from "@scopesnap/storage";
import { mediaCheckpointAfterFailure } from "./media-retry";

describe("media checkpoints", () => {
  it("does not repeat a stage that already succeeded", () => {
    const required = stagesForUploadKind.video;
    const finished = new Set(["probe", "thumbnail"]);
    const next = required.filter((stage) => stageAction(finished.has(stage) ? "succeeded" : "pending") === "run");
    expect(next).toEqual(["audio", "frames"]);
    expect(stageAction("failed")).toBe("run");
    expect(mediaCheckpointAfterFailure({ attempt: 1, maxAttempts: 3 })).toBe("PENDING");
    expect(mediaCheckpointAfterFailure({ attempt: 2, maxAttempts: 3 })).toBe("PENDING");
    expect(mediaCheckpointAfterFailure({ attempt: 3, maxAttempts: 3 })).toBe("FAILED");
    expect(stagesForUploadKind.voice).toEqual(["probe", "audio"]);
    expect(stagesForUploadKind.photo).toEqual(["probe", "thumbnail"]);
  });
});
