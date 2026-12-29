import { describe, expect, it } from "vitest";
import {
  frameFallbackOffsets,
  lastSafeOffsetMs,
  planFrameOffsets,
  visitFrameCap,
} from "./frame-sample";

describe("planFrameOffsets", () => {
  it("samples a video that has no bookmarks", () => {
    const offsets = planFrameOffsets({ durationMs: 12_000, bookmarkOffsets: [] });
    expect(offsets.length).toBeGreaterThan(1);
    expect(offsets[0]).toBe(0);
    expect(offsets.at(-1)).toBe(lastSafeOffsetMs(12_000));
    expect(offsets.at(-1)).toBeLessThan(12_000);
    expect(offsets.every((offset) => offset <= lastSafeOffsetMs(12_000))).toBe(true);
    expect(offsets.length).toBe(visitFrameCap);
  });

  it("retries a failed seek at earlier times inside the video", () => {
    expect(frameFallbackOffsets(11_999, 12_000)).toEqual([
      lastSafeOffsetMs(12_000),
      lastSafeOffsetMs(12_000) - 250,
      lastSafeOffsetMs(12_000) - 500,
      0,
    ]);
    expect(frameFallbackOffsets(0, 12_000)).toEqual([0]);
  });

  it("keeps bookmark times and stays inside the cap", () => {
    const offsets = planFrameOffsets({
      durationMs: 60_000,
      bookmarkOffsets: [5_000, 25_000, 5_000],
    });
    expect(offsets).toContain(5_000);
    expect(offsets).toContain(25_000);
    expect(offsets.length).toBeLessThanOrEqual(visitFrameCap);
  });

  it("still plans a frame when duration is unknown", () => {
    expect(planFrameOffsets({ durationMs: 0, bookmarkOffsets: [] })).toEqual([0]);
  });
});
