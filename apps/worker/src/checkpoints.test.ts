import { describe, expect, it } from "vitest";
import { stageAction, stagesForUploadKind } from "@scopesnap/storage";

describe("media checkpoints", () => {
  it("does not repeat a stage that already succeeded", () => {
    const required = stagesForUploadKind.video;
    const finished = new Set(["probe", "thumbnail"]);
    const next = required.filter((stage) => stageAction(finished.has(stage) ? "succeeded" : "pending") === "run");
    expect(next).toEqual(["audio", "frames"]);
    expect(stageAction("failed")).toBe("run");
    expect(stagesForUploadKind.voice).toEqual(["probe", "audio"]);
    expect(stagesForUploadKind.photo).toEqual(["probe", "thumbnail"]);
  });
});
