import { describe, expect, it } from "vitest";
import { duplicateRoomNames, roomsOverlap } from "./room-rules";

describe("accepted room list rules", () => {
  it("still rejects overlapping rooms and duplicate names on a later revision", () => {
    expect(
      roomsOverlap([
        { ranges: [{ startMs: 0, endMs: 10_000 }] },
        { ranges: [{ startMs: 9_000, endMs: 20_000 }] },
      ]),
    ).toBe(true);
    expect(duplicateRoomNames(["Kitchen", "the kitchen"])).toEqual(["the kitchen"]);
  });
});
