import { describe, expect, it } from "vitest";
import { groundRoomDimensions, mockDimensions } from "./dimensions";
import type { EvidencePacket } from "./packet";
import { mockBanner } from "./catalog";

const packet: EvidencePacket = {
  walkthroughId: "walk",
  durationMs: 1000,
  areas: [{ id: "area-kitchen", label: "Kitchen" }],
  markers: [],
  frames: [{ id: "frame-1", offsetMs: 0 }],
  segments: [
    {
      id: "seg-1",
      text: "This kitchen is 12 by 14 with 8 foot ceilings.",
      startMs: 0,
      endMs: 1000,
      areaId: "area-kitchen",
    },
  ],
  evidenceIds: ["frame-1"],
  notes: [],
  measurements: [{ id: "m-1", areaId: "area-kitchen", quantity: "12", unit: "ft" }],
  dimensions: [],
  answers: [],
  frameCount: 1,
};

const cites = {
  transcriptSegmentIds: ["seg-1"],
  evidenceIds: [],
  measurementIds: [],
  noteIds: [],
};

describe("groundRoomDimensions", () => {
  it("keeps a stated size only when the citation contains that number", () => {
    const rooms = groundRoomDimensions(packet, {
      rooms: [
        {
          areaId: "area-kitchen",
          length: "12",
          width: "14",
          height: "8",
          unit: "ft",
          lengthOrigin: "stated",
          widthOrigin: "stated",
          heightOrigin: "stated",
          cites,
        },
      ],
    });
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.lengthOrigin).toBe("STATED");
    expect(rooms[0]?.requiresReview).toBe(false);
  });

  it("drops an invented stated size", () => {
    const rooms = groundRoomDimensions(packet, {
      rooms: [
        {
          areaId: "area-kitchen",
          length: "20",
          width: "14",
          height: "8",
          unit: "ft",
          lengthOrigin: "stated",
          widthOrigin: "stated",
          heightOrigin: "stated",
          cites,
        },
      ],
    });
    expect(rooms).toEqual([]);
  });

  it("allows an estimated axis when that axis was not stated", () => {
    const rooms = groundRoomDimensions(packet, {
      rooms: [
        {
          areaId: "area-kitchen",
          length: "12",
          width: "14",
          height: "9",
          unit: "ft",
          lengthOrigin: "stated",
          widthOrigin: "stated",
          heightOrigin: "estimated",
          cites: { ...cites, evidenceIds: ["frame-1"] },
        },
      ],
    });
    expect(rooms[0]?.height).toBe("9");
    expect(rooms[0]?.heightOrigin).toBe("ESTIMATED");
    expect(rooms[0]?.requiresReview).toBe(true);
  });

  it("defaults a missing unit to feet", () => {
    const rooms = groundRoomDimensions(packet, {
      rooms: [
        {
          areaId: "area-kitchen",
          length: "12",
          width: "14",
          height: "8",
          unit: "  ",
          lengthOrigin: "stated",
          widthOrigin: "stated",
          heightOrigin: "stated",
          cites,
        },
      ],
    });
    expect(rooms[0]?.unit).toBe("ft");
  });

  it("labels mock dimensions as sample data", () => {
    const mock = mockDimensions(packet);
    expect(mock.rooms[0]?.lengthOrigin).toBe("estimated");
    expect(mockBanner).toMatch(/Sample/);
  });
});
