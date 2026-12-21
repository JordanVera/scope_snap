import { describe, expect, it } from "vitest";
import {
  addRoom,
  defaultSplitMs,
  formatClock,
  mergeIntoPrevious,
  removeRoom,
  renameRoom,
  roomListIssue,
  splitBounds,
  splitRoom,
  toConfirmInput,
  type EditableRoom,
} from "./room-edit";

function room(id: string, name: string, ranges: EditableRoom["ranges"]): EditableRoom {
  return {
    id,
    name,
    ranges,
    needsReview: false,
    announcedByVoice: true,
    confidence: 90,
    announcement: null,
    thumbnailUrl: null,
  };
}

const kitchen = room("kitchen", "Kitchen", [{ startMs: 0, endMs: 20_000 }]);
const bath = room("bath", "Bath", [{ startMs: 20_000, endMs: 45_000 }]);
const kitchenAgain = room("kitchen-2", "Kitchen again", [{ startMs: 45_000, endMs: 60_000 }]);

describe("room list editing", () => {
  it("renames and removes without changing the original list", () => {
    const original = [kitchen, bath];
    const renamed = renameRoom(original, "bath", "Primary bath");
    expect(renamed[1]?.name).toBe("Primary bath");
    expect(original[1]?.name).toBe("Bath");
    expect(removeRoom(original, "kitchen").map((item) => item.id)).toEqual(["bath"]);
  });

  it("merges a room into the one above and keeps both time ranges", () => {
    const merged = mergeIntoPrevious([kitchen, bath, kitchenAgain], "kitchen-2");
    expect(merged.map((item) => item.name)).toEqual(["Kitchen", "Bath"]);
    expect(merged[1]?.ranges).toEqual([{ startMs: 20_000, endMs: 60_000 }]);
    const lateMerge = mergeIntoPrevious([kitchen, bath], "bath");
    expect(lateMerge).toHaveLength(1);
    expect(lateMerge[0]?.ranges).toEqual([{ startMs: 0, endMs: 45_000 }]);
  });

  it("does nothing when the first room is asked to merge upward", () => {
    expect(mergeIntoPrevious([kitchen, bath], "kitchen")).toEqual([kitchen, bath]);
  });

  it("splits a room at a time and keeps every second accounted for", () => {
    const split = splitRoom([kitchen, bath], "kitchen", 8000, "new", "Kitchen 2");
    expect(split.map((item) => item.name)).toEqual(["Kitchen", "Kitchen 2", "Bath"]);
    expect(split[0]?.ranges).toEqual([{ startMs: 0, endMs: 8000 }]);
    expect(split[1]?.ranges).toEqual([{ startMs: 8000, endMs: 20_000 }]);
    expect(split[1]?.needsReview).toBe(true);
  });

  it("splits a room that came back later by moving the later time to the new room", () => {
    const comeback = room("kitchen", "Kitchen", [
      { startMs: 0, endMs: 10_000 },
      { startMs: 40_000, endMs: 60_000 },
    ]);
    const split = splitRoom([comeback], "kitchen", 30_000, "n", "Kitchen 2");
    expect(split[0]?.ranges).toEqual([{ startMs: 0, endMs: 10_000 }]);
    expect(split[1]?.ranges).toEqual([{ startMs: 40_000, endMs: 60_000 }]);
  });

  it("refuses a split that leaves one side empty", () => {
    expect(splitRoom([kitchen], "kitchen", 0, "n", "x")).toEqual([kitchen]);
    expect(splitRoom([kitchen], "kitchen", 20_000, "n", "x")).toEqual([kitchen]);
  });

  it("finds the middle of a room and the limits of a split", () => {
    expect(defaultSplitMs(kitchen)).toBe(10_000);
    expect(splitBounds(kitchen)).toEqual({ minMs: 1000, maxMs: 19_000 });
    expect(defaultSplitMs(room("tiny", "Tiny", [{ startMs: 0, endMs: 1000 }]))).toBeNull();
    expect(splitBounds(room("none", "None", []))).toBeNull();
  });

  it("adds a room with no video time and ignores a blank name", () => {
    const added = addRoom([kitchen], "pantry", " Pantry ");
    expect(added[1]).toMatchObject({ id: "pantry", name: "Pantry", ranges: [] });
    expect(addRoom([kitchen], "blank", "   ")).toEqual([kitchen]);
  });
});

describe("confirming", () => {
  it("blocks blank and repeated names", () => {
    expect(roomListIssue([kitchen, bath])).toBeNull();
    expect(roomListIssue([kitchen, renameRoom([bath], "bath", "  ")[0]!])).toMatch(/name/);
    expect(roomListIssue([kitchen, renameRoom([bath], "bath", "the kitchen")[0]!])).toMatch(/twice/);
  });

  it("sends a trimmed name and merged ranges", () => {
    const messy = room("a", "  Den ", [
      { startMs: 0, endMs: 5000 },
      { startMs: 4000, endMs: 9000 },
    ]);
    expect(toConfirmInput([messy])).toEqual([{ id: "a", name: "Den", ranges: [{ startMs: 0, endMs: 9000 }] }]);
  });

  it("writes time as minutes and seconds", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(83_000)).toBe("1:23");
    expect(formatClock(600_000)).toBe("10:00");
  });
});
