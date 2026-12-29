import { describe, expect, it } from "vitest";
import { derivePipeline } from "./pipeline";
import { duplicateRoomNames, roomsOverlap } from "./room-rules";

describe("derivePipeline", () => {
  it("waits on media before any run exists", () => {
    expect(derivePipeline({ mediaPending: true, stages: {}, run: null, roomsState: "none" }).phase).toBe(
      "preparing_media",
    );
    expect(derivePipeline({ mediaPending: false, stages: {}, run: null, roomsState: "none" }).phase).toBe(
      "not_started",
    );
  });

  it("lets a photo-only visit start without waiting on audio", () => {
    expect(
      derivePipeline({
        mediaPending: false,
        stages: {},
        run: null,
        roomsState: "none",
      }).phase,
    ).toBe("not_started");
  });

  it("shows finding rooms until transcription and rooms are done", () => {
    const early = derivePipeline({
      mediaPending: false,
      stages: { transcribe: "succeeded", rooms: "pending" },
      run: { status: "pending" },
      roomsState: "none",
    });
    expect(early).toEqual({ phase: "finding_rooms", label: "Finding rooms" });
  });

  it("does not pause for room confirmation after rooms succeed", () => {
    const drafting = derivePipeline({
      mediaPending: false,
      stages: { transcribe: "succeeded", rooms: "succeeded", observe: "pending" },
      run: { status: "pending" },
      roomsState: "confirmed",
    });
    expect(drafting.phase).toBe("drafting_scope");
    const leftover = derivePipeline({
      mediaPending: false,
      stages: { transcribe: "succeeded", rooms: "succeeded" },
      run: { status: "succeeded" },
      roomsState: "awaiting_confirmation",
    });
    expect(leftover.phase).toBe("drafting_scope");
  });

  it("drafts scope after rooms are accepted, then reports ready", () => {
    const drafting = derivePipeline({
      mediaPending: false,
      stages: { transcribe: "succeeded", rooms: "succeeded", observe: "pending" },
      run: { status: "pending" },
      roomsState: "confirmed",
    });
    expect(drafting.phase).toBe("drafting_scope");
    const done = derivePipeline({
      mediaPending: false,
      stages: { transcribe: "succeeded", rooms: "succeeded", checks: "succeeded" },
      run: { status: "succeeded" },
      roomsState: "confirmed",
    });
    expect(done).toEqual({ phase: "ready_for_review", label: "Ready to review" });
  });

  it("reports a failed run so the person can retry", () => {
    const failed = derivePipeline({
      mediaPending: false,
      stages: { transcribe: "failed" },
      run: { status: "failed" },
      roomsState: "none",
    });
    expect(failed.phase).toBe("failed");
  });

  it("reports failed media instead of waiting on preparing media", () => {
    expect(
      derivePipeline({
        mediaPending: true,
        mediaFailed: true,
        stages: {},
        run: null,
        roomsState: "none",
      }).phase,
    ).toBe("failed");
  });

  it("keeps finding rooms while a frames retry is still pending", () => {
    expect(
      derivePipeline({
        mediaPending: false,
        mediaFailed: false,
        stages: { transcribe: "succeeded", rooms: "not_started" },
        run: { status: "pending" },
        roomsState: "none",
      }).phase,
    ).toBe("finding_rooms");
  });

  it("reports a terminal frames failure after retries are exhausted", () => {
    expect(
      derivePipeline({
        mediaPending: true,
        mediaFailed: true,
        stages: { transcribe: "succeeded" },
        run: { status: "pending" },
        roomsState: "none",
      }).phase,
    ).toBe("failed");
  });
});

describe("room list rules", () => {
  it("rejects two rooms that hold the same moment", () => {
    expect(
      roomsOverlap([
        { ranges: [{ startMs: 0, endMs: 10_000 }] },
        { ranges: [{ startMs: 9_000, endMs: 20_000 }] },
      ]),
    ).toBe(true);
  });

  it("allows a room to come back later without overlapping another", () => {
    expect(
      roomsOverlap([
        {
          ranges: [
            { startMs: 0, endMs: 10_000 },
            { startMs: 30_000, endMs: 40_000 },
          ],
        },
        { ranges: [{ startMs: 10_000, endMs: 30_000 }] },
      ]),
    ).toBe(false);
  });

  it("finds a name that compares equal to an earlier one", () => {
    expect(duplicateRoomNames(["Kitchen", "Bath", "the kitchen"])).toEqual(["the kitchen"]);
    expect(duplicateRoomNames(["Bedroom 1", "Bedroom 2"])).toEqual([]);
  });
});
