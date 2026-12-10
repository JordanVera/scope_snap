import { describe, expect, it } from "vitest";
import {
  measurementAccepted,
  recoverWalkthrough,
  segmentSaved,
  stillIntent,
} from "./decisions";

describe("capture commit decisions", () => {
  it("does not treat a cache path as a saved segment", () => {
    const cachePath = "file:///var/mobile/Containers/Data/Application/x/Library/Caches/Camera/clip.mov";
    expect(segmentSaved({ path: cachePath, committed: false })).toBe(false);
    expect(segmentSaved({ path: cachePath, committed: true })).toBe(false);
  });

  it("accepts a document-directory path only after the row commits", () => {
    const documentPath = "walkthroughs/018f0b3e-7c3a-7c3a-8c3a-8c3a8c3a8c3a/clip.mp4";
    expect(segmentSaved({ path: documentPath, committed: false })).toBe(false);
    expect(segmentSaved({ path: documentPath, committed: true })).toBe(true);
  });

  it("turns a photo intent during recording into a bookmark", () => {
    expect(stillIntent(true)).toBe("bookmark");
    expect(stillIntent(false)).toBe("photo");
  });

  it("rejects a measurement written as scientific notation", () => {
    expect(measurementAccepted("1e2")).toBe(false);
    expect(measurementAccepted("12.5")).toBe(true);
  });

  it("keeps committed segments and drops an unfinished recording", () => {
    const recovered = recoverWalkthrough({
      status: "recording",
      committedSegmentIds: ["segment-1"],
      unfinishedFile: true,
    });
    expect(recovered.status).toBe("review");
    expect(recovered.interrupted).toBe(true);
    expect(recovered.keptSegmentIds).toEqual(["segment-1"]);
    expect(recovered.keptUnfinishedFile).toBe(false);
  });
});
