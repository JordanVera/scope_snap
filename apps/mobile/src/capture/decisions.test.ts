import { describe, expect, it } from "vitest";
import {
  canCreateProject,
  draftProjectName,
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

describe("one-tap capture", () => {
  it("lets only roles that can create projects start a draft project", () => {
    expect(canCreateProject("OWNER")).toBe(true);
    expect(canCreateProject("ESTIMATOR")).toBe(true);
    expect(canCreateProject("FIELD_TECHNICIAN")).toBe(false);
    expect(canCreateProject("VIEWER")).toBe(false);
    expect(canCreateProject(null)).toBe(false);
    expect(canCreateProject("SUPERUSER")).toBe(false);
  });

  it("names a draft project from the label, or from the local time", () => {
    const when = new Date(2026, 11, 20, 15, 41);
    expect(draftProjectName("  12 Oak   Street ", when)).toBe("12 Oak Street");
    expect(draftProjectName("", when)).toBe("Walkthrough Dec 20, 3:41 PM");
    expect(draftProjectName(null, new Date(2026, 0, 2, 0, 5))).toBe("Walkthrough Jan 2, 12:05 AM");
    expect(draftProjectName("x".repeat(500), when)).toHaveLength(200);
  });
});
