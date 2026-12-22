import { z } from "zod";
import { groundCites } from "./grounding";
import { packetIds, type EvidencePacket, type PacketSegment } from "./packet";
import type { RoomOutput } from "./schemas";

export type TimeRange = { startMs: number; endMs: number };

/** A room the model proposed, after deterministic checks. Code accepts the list; a person may revise it later. */
export type DetectedRoom = {
  /** The name shown to the person. Unnamed spaces are "Room N". */
  name: string;
  /** What the model wrote, before normalization. */
  modelName: string;
  /** Whole percent, 0 to 100. */
  confidence: number;
  announcedByVoice: boolean;
  needsReview: boolean;
  ranges: TimeRange[];
  citedSegmentIds: string[];
  citedEvidenceIds: string[];
  /** An existing property area with the same name, so confirming does not create a duplicate. */
  matchedAreaId: string | null;
};

export const maxRooms = 40;

const storedRangesSchema = z.array(
  z.object({ startMs: z.number().int().min(0), endMs: z.number().int().min(1) }),
);

/** Reads a stored ranges column. A malformed value is an empty list, never a throw in a job. */
export function parseRanges(value: unknown): TimeRange[] {
  const parsed = storedRangesSchema.safeParse(value);
  return parsed.success ? parsed.data.filter((range) => range.endMs > range.startMs) : [];
}
const maxNameLength = 80;

const numberWords: Record<string, string> = {
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  first: "1",
  second: "2",
  third: "3",
};

const stopWords = new Set(["the", "a", "an", "our", "my", "this", "that"]);

const synonyms: Record<string, string> = {
  bathroom: "bath",
  primary: "master",
};

/**
 * A comparison key for a room name. "The Kitchen", "kitchen", and "Bedroom two" and "bedroom 2"
 * compare equal. It does not guess that two different words mean the same room.
 */
export function roomKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word.length > 0 && !stopWords.has(word))
    .map((word) => numberWords[word] ?? synonyms[word] ?? word)
    .join(" ");
}

export function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  const sorted = [...ranges].sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
  const merged: TimeRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, range.endMs);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function rangesDurationMs(ranges: readonly TimeRange[]): number {
  return ranges.reduce((total, range) => total + Math.max(0, range.endMs - range.startMs), 0);
}

function clampRanges(ranges: readonly TimeRange[], durationMs: number): TimeRange[] {
  const clamped: TimeRange[] = [];
  for (const range of ranges) {
    if (!Number.isFinite(range.startMs) || !Number.isFinite(range.endMs)) {
      continue;
    }
    const startMs = Math.max(0, Math.round(range.startMs));
    const endMs = Math.min(durationMs, Math.round(range.endMs));
    if (endMs > startMs) {
      clamped.push({ startMs, endMs });
    }
  }
  return mergeRanges(clamped);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function walkthroughDurationMs(packet: EvidencePacket): number {
  const spoken = packet.segments.reduce((highest, segment) => Math.max(highest, segment.endMs), 0);
  const duration = Math.max(packet.durationMs, spoken);
  return duration > 0 ? duration : Number.MAX_SAFE_INTEGER;
}

type Draft = DetectedRoom & { key: string };

/**
 * Turns model output into room proposals the app can show.
 *
 * - A room with no transcript, frame, photo, or manual marker behind it is dropped. A room is never invented.
 * - A claim that a room was announced aloud is kept only when a real transcript segment is cited.
 * - A room grounded by a frame or photo can stand without speech.
 * - The same room named twice becomes one room with more than one time range.
 * - Time ranges stay inside the walkthrough and do not overlap between rooms.
 */
export function normalizeRooms(packet: EvidencePacket, output: RoomOutput): DetectedRoom[] {
  const ids = packetIds(packet);
  const segmentById = new Map(packet.segments.map((segment) => [segment.id, segment]));
  const frameOffset = new Map(packet.frames.map((frame) => [frame.id, frame.offsetMs]));
  const duration = walkthroughDurationMs(packet);
  const markerKeys = new Set(packet.markers.map((marker) => roomKey(marker.label)).filter((key) => key.length > 0));
  const areaByKey = new Map<string, string>();
  for (const area of packet.areas) {
    const key = roomKey(area.label);
    if (key.length > 0 && !areaByKey.has(key)) {
      areaByKey.set(key, area.id);
    }
  }

  const drafts: Draft[] = [];
  for (const room of output.rooms) {
    const grounded = groundCites(room.cites, ids).cites;
    const key = roomKey(room.name);
    const marked = key.length > 0 && markerKeys.has(key);
    const hasVoice = grounded.transcriptSegmentIds.length > 0;
    const hasFrame = grounded.evidenceIds.length > 0;
    if (!hasVoice && !hasFrame && !marked) {
      continue;
    }

    let ranges = clampRanges(room.segments, duration);
    let derivedRanges = false;
    if (ranges.length === 0) {
      derivedRanges = true;
      const fromSpeech: TimeRange[] = grounded.transcriptSegmentIds.flatMap((id) => {
        const segment = segmentById.get(id);
        return segment ? [{ startMs: segment.startMs, endMs: segment.endMs }] : [];
      });
      const fromFrames: TimeRange[] = grounded.evidenceIds.flatMap((id) => {
        const offset = frameOffset.get(id);
        return typeof offset === "number" ? [{ startMs: offset, endMs: offset + 1000 }] : [];
      });
      const fromMarkers: TimeRange[] = marked
        ? packet.markers
            .filter((marker) => roomKey(marker.label) === key)
            .map((marker) => ({ startMs: marker.atMs, endMs: marker.atMs + 1000 }))
        : [];
      ranges = clampRanges([...fromSpeech, ...fromFrames, ...fromMarkers], duration);
    }

    const announcedByVoice = room.announcedByVoice && hasVoice;
    const unnamed = key.length === 0;
    const voiceDowngraded = room.announcedByVoice && !hasVoice;
    drafts.push({
      key,
      name: room.name.replace(/\s+/g, " ").trim().slice(0, maxNameLength),
      modelName: room.name.replace(/\s+/g, " ").trim().slice(0, maxNameLength),
      confidence: Math.round(Math.min(1, Math.max(0, room.confidence)) * 100),
      announcedByVoice,
      needsReview: room.needsReview || unnamed || derivedRanges || voiceDowngraded,
      ranges,
      citedSegmentIds: grounded.transcriptSegmentIds,
      citedEvidenceIds: grounded.evidenceIds,
      matchedAreaId: null,
    });
  }

  const merged: Draft[] = [];
  const byKey = new Map<string, Draft>();
  for (const draft of drafts) {
    const prior = draft.key.length > 0 ? byKey.get(draft.key) : undefined;
    if (!prior) {
      merged.push(draft);
      if (draft.key.length > 0) {
        byKey.set(draft.key, draft);
      }
      continue;
    }
    prior.ranges = mergeRanges([...prior.ranges, ...draft.ranges]);
    prior.citedSegmentIds = unique([...prior.citedSegmentIds, ...draft.citedSegmentIds]);
    prior.citedEvidenceIds = unique([...prior.citedEvidenceIds, ...draft.citedEvidenceIds]);
    prior.confidence = Math.max(prior.confidence, draft.confidence);
    prior.announcedByVoice = prior.announcedByVoice || draft.announcedByVoice;
    prior.needsReview = prior.needsReview && draft.needsReview;
  }

  // A moment belongs to one room. The earlier start wins when ranges overlap.
  const slices = merged
    .flatMap((draft, index) => draft.ranges.map((range) => ({ index, ...range })))
    .sort((left, right) => left.startMs - right.startMs || left.index - right.index);
  const resolved = new Map<number, TimeRange[]>();
  let cursor = 0;
  for (const slice of slices) {
    const startMs = Math.max(slice.startMs, cursor);
    if (slice.endMs <= startMs) {
      continue;
    }
    cursor = slice.endMs;
    const list = resolved.get(slice.index) ?? [];
    list.push({ startMs, endMs: slice.endMs });
    resolved.set(slice.index, list);
  }

  const kept = merged
    .map((draft, index) => ({ ...draft, ranges: mergeRanges(resolved.get(index) ?? []) }))
    .filter((draft) => draft.ranges.length > 0)
    .sort((left, right) => (left.ranges[0]?.startMs ?? 0) - (right.ranges[0]?.startMs ?? 0))
    .slice(0, maxRooms);

  const taken = new Set(kept.map((draft) => draft.key).filter((key) => key.length > 0));
  return kept.map((draft, index) => {
    let name = draft.name;
    let key = draft.key;
    if (key.length === 0) {
      let number = index + 1;
      while (taken.has(roomKey(`Room ${number}`))) {
        number += 1;
      }
      name = `Room ${number}`;
      key = roomKey(name);
      taken.add(key);
    }
    return {
      name,
      modelName: draft.modelName,
      confidence: draft.confidence,
      announcedByVoice: draft.announcedByVoice,
      needsReview: draft.needsReview,
      ranges: draft.ranges,
      citedSegmentIds: draft.citedSegmentIds,
      citedEvidenceIds: draft.citedEvidenceIds,
      matchedAreaId: areaByKey.get(key) ?? null,
    };
  });
}

/**
 * Sample rooms for the labeled mock provider. Manual room markers become rooms. Otherwise one
 * room covers the whole visit and needs review. Photos and frames can ground that sample room
 * when there is no transcript. This is not a finished room list.
 */
export function mockRooms(packet: EvidencePacket): RoomOutput {
  const duration = walkthroughDurationMs(packet);
  const end = duration === Number.MAX_SAFE_INTEGER ? 1000 : duration;
  if (packet.markers.length > 0) {
    const ordered = [...packet.markers].sort((left, right) => left.atMs - right.atMs);
    return {
      rooms: ordered.map((marker, index) => ({
        name: marker.label,
        confidence: 0.5,
        announcedByVoice: false,
        needsReview: true,
        segments: [{ startMs: marker.atMs, endMs: ordered[index + 1]?.atMs ?? end }],
        cites: { transcriptSegmentIds: [], evidenceIds: [], measurementIds: [], noteIds: [] },
      })),
    };
  }
  const first = packet.segments[0];
  const visualIds = packet.frames.map((frame) => frame.id);
  if (!first && visualIds.length === 0) {
    return { rooms: [] };
  }
  return {
    rooms: [
      {
        name: "Room 1",
        confidence: 0.3,
        announcedByVoice: false,
        needsReview: true,
        segments: [{ startMs: 0, endMs: end }],
        cites: {
          transcriptSegmentIds: first ? [first.id] : [],
          evidenceIds: first ? [] : visualIds.slice(0, 4),
          measurementIds: [],
          noteIds: [],
        },
      },
    ],
  };
}

/**
 * Attaches a confirmed room to each transcript segment. A segment belongs to the room that holds
 * its midpoint. This is arithmetic on time, not a model call.
 */
export function assignSegmentAreas(
  segments: readonly PacketSegment[],
  rooms: readonly { areaId: string; ranges: readonly TimeRange[] }[],
): PacketSegment[] {
  return segments.map((segment) => {
    const midpoint = (segment.startMs + segment.endMs) / 2;
    const room = rooms.find((candidate) =>
      candidate.ranges.some((range) => midpoint >= range.startMs && midpoint < range.endMs),
    );
    return { ...segment, areaId: room?.areaId ?? null };
  });
}
