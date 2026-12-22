import { describe, expect, it } from "vitest";
import { decideAutoPrepare, type AutoPrepareSnapshot } from "./auto-prepare";

const ready: AutoPrepareSnapshot = {
  walkthrough: { status: "REVIEW", uploadsCompletedAt: "2026-12-21T00:00:00.000Z" },
  triggerConfigured: true,
  pendingRunCount: 0,
  proposedRoomCount: 0,
  mediaFailed: false,
  audioReady: true,
  existingRunCount: 0,
};

describe("decideAutoPrepare", () => {
  it("waits when the visit is unfinished or uploads are not marked", () => {
    expect(decideAutoPrepare({ ...ready, walkthrough: null })).toEqual({
      status: "waiting",
      reason: "missing_walkthrough",
    });
    expect(
      decideAutoPrepare({
        ...ready,
        walkthrough: {
          status: "RECORDING",
          uploadsCompletedAt: "2026-12-21T00:00:00.000Z",
        },
      }),
    ).toEqual({ status: "waiting", reason: "walkthrough_not_in_review" });
    expect(
      decideAutoPrepare({
        ...ready,
        walkthrough: { status: "REVIEW", uploadsCompletedAt: null },
      }),
    ).toEqual({ status: "waiting", reason: "uploads_not_marked" });
  });

  it("lets a photo-only visit queue once audio is ready", () => {
    expect(decideAutoPrepare(ready)).toEqual({ status: "queue", reason: "audio_ready" });
  });

  it("waits for audio and reports a missing worker", () => {
    expect(decideAutoPrepare({ ...ready, audioReady: false })).toEqual({
      status: "waiting",
      reason: "audio_not_ready",
    });
    expect(decideAutoPrepare({ ...ready, mediaFailed: true })).toEqual({
      status: "waiting",
      reason: "media_failed",
    });
    expect(decideAutoPrepare({ ...ready, triggerConfigured: false })).toEqual({
      status: "not_configured",
      reason: "missing_trigger_secret",
    });
  });

  it("does not start a second run", () => {
    expect(decideAutoPrepare({ ...ready, pendingRunCount: 1 })).toEqual({
      status: "exists",
      reason: "pending_run",
    });
    expect(decideAutoPrepare({ ...ready, existingRunCount: 1 })).toEqual({
      status: "exists",
      reason: "run_already_exists",
    });
  });
});
