import { describe, expect, it } from "vitest";
import {
  assignSegmentAreas,
  mockRooms,
  normalizeRooms,
  roomKey,
  stageLabels,
  stagesFrom,
  type EvidencePacket,
  type RoomOutput,
} from "./index";

const empty = {
  transcriptSegmentIds: [],
  evidenceIds: [],
  measurementIds: [],
  noteIds: [],
};

function packet(overrides: Partial<EvidencePacket> = {}): EvidencePacket {
  const frames = overrides.frames ?? [{ id: "frame-1", offsetMs: 40_000 }];
  return {
    walkthroughId: "walk",
    durationMs: 60_000,
    areas: [],
    markers: [],
    segments: [
      {
        id: "seg-kitchen",
        text: "Okay, now entering the kitchen.",
        startMs: 0,
        endMs: 3000,
      },
      {
        id: "seg-bath",
        text: "Now the master bathroom.",
        startMs: 20_000,
        endMs: 23_000,
      },
      { id: "seg-back", text: "Back in the kitchen.", startMs: 45_000, endMs: 48_000 },
    ],
    notes: [],
    measurements: [],
    dimensions: [],
    answers: [],
    ...overrides,
    frames,
    evidenceIds: overrides.evidenceIds ?? frames.map((frame) => frame.id),
    frameCount: overrides.frameCount ?? frames.length,
  };
}

function room(
  partial: Partial<RoomOutput["rooms"][number]> & { name: string },
): RoomOutput["rooms"][number] {
  return {
    confidence: 0.9,
    announcedByVoice: true,
    needsReview: false,
    segments: [],
    cites: empty,
    ...partial,
  };
}

describe("room names", () => {
  it("compares the same room written two ways and keeps different rooms apart", () => {
    expect(roomKey("The Kitchen")).toBe(roomKey("kitchen"));
    expect(roomKey("Bedroom two")).toBe(roomKey("bedroom 2"));
    expect(roomKey("Primary bathroom")).toBe(roomKey("master bath"));
    expect(roomKey("Bedroom 1")).not.toBe(roomKey("Bedroom 2"));
    expect(roomKey("main bathroom")).not.toBe(roomKey("master bathroom"));
  });
});

describe("room stage order", () => {
  it("runs rooms after transcription and before observation", () => {
    expect(stagesFrom("transcribe").slice(0, 4)).toEqual([
      "transcribe",
      "rooms",
      "dimensions",
      "observe",
    ]);
    expect(stagesFrom("observe")).not.toContain("rooms");
    expect(stagesFrom("observe")).not.toContain("dimensions");
    expect(stageLabels.rooms).toBe("Finding rooms");
    expect(stageLabels.dimensions).toBe("Estimating room size");
  });
});

describe("normalizeRooms", () => {
  it("keeps a room announced aloud and cites the transcript", () => {
    const rooms = normalizeRooms(packet(), {
      rooms: [
        room({
          name: "Kitchen",
          segments: [{ startMs: 0, endMs: 20_000 }],
          cites: { ...empty, transcriptSegmentIds: ["seg-kitchen"] },
        }),
      ],
    });
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.announcedByVoice).toBe(true);
    expect(rooms[0]?.needsReview).toBe(false);
    expect(rooms[0]?.confidence).toBe(90);
    expect(rooms[0]?.citedSegmentIds).toEqual(["seg-kitchen"]);
  });

  it("drops a room that has no transcript, frame, or marker behind it", () => {
    const rooms = normalizeRooms(packet(), {
      rooms: [
        room({ name: "Wine cellar", segments: [{ startMs: 0, endMs: 5000 }] }),
        room({
          name: "Garage",
          segments: [{ startMs: 0, endMs: 5000 }],
          cites: { ...empty, transcriptSegmentIds: ["invented-segment"] },
        }),
      ],
    });
    expect(rooms).toEqual([]);
  });

  it("does not trust a voice claim without a real transcript cite", () => {
    const rooms = normalizeRooms(packet(), {
      rooms: [
        room({
          name: "Hallway",
          announcedByVoice: true,
          segments: [{ startMs: 38_000, endMs: 44_000 }],
          cites: { ...empty, evidenceIds: ["frame-1"] },
        }),
      ],
    });
    expect(rooms[0]?.announcedByVoice).toBe(false);
    expect(rooms[0]?.needsReview).toBe(true);
  });

  it("merges a revisit into the same room with two time ranges", () => {
    const rooms = normalizeRooms(packet(), {
      rooms: [
        room({
          name: "Kitchen",
          segments: [{ startMs: 0, endMs: 20_000 }],
          cites: { ...empty, transcriptSegmentIds: ["seg-kitchen"] },
        }),
        room({
          name: "master bathroom",
          segments: [{ startMs: 20_000, endMs: 45_000 }],
          cites: { ...empty, transcriptSegmentIds: ["seg-bath"] },
        }),
        room({
          name: "The kitchen",
          segments: [{ startMs: 45_000, endMs: 60_000 }],
          cites: { ...empty, transcriptSegmentIds: ["seg-back"] },
        }),
      ],
    });
    expect(rooms.map((item) => item.name)).toEqual(["Kitchen", "master bathroom"]);
    expect(rooms[0]?.ranges).toEqual([
      { startMs: 0, endMs: 20_000 },
      { startMs: 45_000, endMs: 60_000 },
    ]);
    expect(rooms[0]?.citedSegmentIds).toEqual(["seg-kitchen", "seg-back"]);
  });

  it("names an unnamed space Room N and flags it", () => {
    const rooms = normalizeRooms(packet(), {
      rooms: [
        room({
          name: "the",
          announcedByVoice: false,
          segments: [{ startMs: 38_000, endMs: 44_000 }],
          cites: { ...empty, evidenceIds: ["frame-1"] },
        }),
      ],
    });
    expect(rooms[0]?.name).toBe("Room 1");
    expect(rooms[0]?.needsReview).toBe(true);
  });

  it("keeps ranges inside the visit and out of each other", () => {
    const rooms = normalizeRooms(packet(), {
      rooms: [
        room({
          name: "Kitchen",
          segments: [{ startMs: -500, endMs: 25_000 }],
          cites: { ...empty, transcriptSegmentIds: ["seg-kitchen"] },
        }),
        room({
          name: "Bath",
          segments: [{ startMs: 20_000, endMs: 999_999 }],
          cites: { ...empty, transcriptSegmentIds: ["seg-bath"] },
        }),
      ],
    });
    expect(rooms[0]?.ranges).toEqual([{ startMs: 0, endMs: 25_000 }]);
    expect(rooms[1]?.ranges).toEqual([{ startMs: 25_000, endMs: 60_000 }]);
  });

  it("flags a room whose time ranges came from its cites instead of the model", () => {
    const rooms = normalizeRooms(packet(), {
      rooms: [
        room({
          name: "Kitchen",
          cites: { ...empty, transcriptSegmentIds: ["seg-kitchen"] },
        }),
      ],
    });
    expect(rooms[0]?.ranges).toEqual([{ startMs: 0, endMs: 3000 }]);
    expect(rooms[0]?.needsReview).toBe(true);
  });

  it("links a detected room to an existing area with the same name", () => {
    const rooms = normalizeRooms(
      packet({ areas: [{ id: "area-kitchen", label: "kitchen" }] }),
      {
        rooms: [
          room({
            name: "The Kitchen",
            segments: [{ startMs: 0, endMs: 10_000 }],
            cites: { ...empty, transcriptSegmentIds: ["seg-kitchen"] },
          }),
        ],
      },
    );
    expect(rooms[0]?.matchedAreaId).toBe("area-kitchen");
  });

  it("keeps a room grounded only by a frame or photo", () => {
    const rooms = normalizeRooms(
      packet({ segments: [], frames: [{ id: "photo-1", offsetMs: 0 }] }),
      {
        rooms: [
          room({
            name: "Kitchen",
            announcedByVoice: false,
            needsReview: false,
            segments: [{ startMs: 0, endMs: 1000 }],
            cites: { ...empty, evidenceIds: ["photo-1"] },
          }),
        ],
      },
    );
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.name).toBe("Kitchen");
    expect(rooms[0]?.announcedByVoice).toBe(false);
    expect(rooms[0]?.needsReview).toBe(false);
    expect(rooms[0]?.citedEvidenceIds).toEqual(["photo-1"]);
  });

  it("accepts a manual marker as evidence for a room", () => {
    const marked = packet({
      markers: [{ areaId: "area-den", label: "Den", atMs: 10_000 }],
    });
    const rooms = normalizeRooms(marked, mockRooms(marked));
    expect(rooms.map((item) => item.name)).toEqual(["Den"]);
    expect(rooms[0]?.ranges).toEqual([{ startMs: 10_000, endMs: 60_000 }]);
  });
});

describe("mock rooms", () => {
  it("proposes one reviewable room and no price", () => {
    const sample = packet();
    const rooms = normalizeRooms(sample, mockRooms(sample));
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.needsReview).toBe(true);
    expect(JSON.stringify(rooms)).not.toMatch(/\$\d|markup|margin/);
  });

  it("grounds a photo-only mock room on the photo ids", () => {
    const sample = packet({
      segments: [],
      frames: [
        { id: "photo-1", offsetMs: 0 },
        { id: "photo-2", offsetMs: 1000 },
      ],
    });
    const rooms = normalizeRooms(sample, mockRooms(sample));
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.citedEvidenceIds).toEqual(["photo-1", "photo-2"]);
    expect(rooms[0]?.needsReview).toBe(true);
  });
});

describe("assignSegmentAreas", () => {
  it("gives each segment the confirmed room that holds its midpoint", () => {
    const assigned = assignSegmentAreas(packet().segments, [
      {
        areaId: "area-kitchen",
        ranges: [
          { startMs: 0, endMs: 10_000 },
          { startMs: 40_000, endMs: 60_000 },
        ],
      },
      { areaId: "area-bath", ranges: [{ startMs: 10_000, endMs: 40_000 }] },
    ]);
    expect(assigned.map((segment) => segment.areaId)).toEqual([
      "area-kitchen",
      "area-bath",
      "area-kitchen",
    ]);
  });

  it("leaves a segment outside every room without an area", () => {
    const assigned = assignSegmentAreas(packet().segments, [
      { areaId: "area-kitchen", ranges: [{ startMs: 0, endMs: 5000 }] },
    ]);
    expect(assigned[1]?.areaId).toBeNull();
  });
});
