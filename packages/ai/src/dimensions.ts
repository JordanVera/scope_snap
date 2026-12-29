import { packetIds, type EvidencePacket } from "./packet";
import { groundCites, knownArea } from "./grounding";
import type { Cites, DimensionOutput } from "./schemas";
import { mockBanner } from "./catalog";

export type DimensionOriginName = "STATED" | "MEASURED" | "ESTIMATED";

export type GroundedAxis = {
  value: string;
  origin: DimensionOriginName;
};

export type GroundedRoomDimension = {
  areaId: string;
  length: string;
  width: string;
  height: string | null;
  unit: string;
  lengthOrigin: DimensionOriginName;
  widthOrigin: DimensionOriginName;
  heightOrigin: DimensionOriginName | null;
  requiresReview: boolean;
  cites: Cites;
};

const decimalPattern = /^\d+(\.\d+)?$/;

function textContainsQuantity(text: string, quantity: string): boolean {
  const normalized = quantity.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
  const pattern = new RegExp(`(?<![\\d.])${normalized.replace(".", "\\.")}(?![\\d])`);
  return pattern.test(text);
}

function citedText(packet: EvidencePacket, cites: Cites): string {
  const segments = packet.segments
    .filter((segment) => cites.transcriptSegmentIds.includes(segment.id))
    .map((segment) => segment.text);
  const notes = packet.notes
    .filter((note) => cites.noteIds.includes(note.id))
    .map((note) => note.body);
  return [...segments, ...notes].join(" ");
}

function measurementMatch(
  packet: EvidencePacket,
  cites: Cites,
  value: string,
): boolean {
  return packet.measurements.some(
    (measurement) =>
      cites.measurementIds.includes(measurement.id) && measurement.quantity === value,
  );
}

function photoCited(packet: EvidencePacket, cites: Cites): boolean {
  const ids = new Set(packet.evidenceIds);
  return cites.evidenceIds.some((id) => ids.has(id));
}

function groundAxis(input: {
  value: string | null;
  origin: "stated" | "estimated" | null;
  packet: EvidencePacket;
  cites: Cites;
}): GroundedAxis | null {
  if (!input.value || !decimalPattern.test(input.value) || !input.origin) {
    return null;
  }
  if (input.origin === "estimated") {
    return { value: input.value, origin: "ESTIMATED" };
  }
  if (measurementMatch(input.packet, input.cites, input.value)) {
    return { value: input.value, origin: "MEASURED" };
  }
  const text = citedText(input.packet, input.cites);
  if (text && textContainsQuantity(text, input.value)) {
    return { value: input.value, origin: "STATED" };
  }
  // Readable photo text cannot be checked without OCR. A cited frame or photo is the source.
  if (photoCited(input.packet, input.cites)) {
    return { value: input.value, origin: "STATED" };
  }
  return null;
}

/**
 * Keeps a stated axis only when a cited source contains it. An estimated axis is allowed
 * only when that axis was not stated. The model does not return derived areas.
 */
export function groundRoomDimensions(
  packet: EvidencePacket,
  output: DimensionOutput,
  preferredUnit = "ft",
): GroundedRoomDimension[] {
  const ids = packetIds(packet);
  const rooms: GroundedRoomDimension[] = [];
  for (const room of output.rooms) {
    const areaId = knownArea(room.areaId, ids);
    if (!areaId) {
      continue;
    }
    const cites = groundCites(room.cites, ids).cites;
    const length = groundAxis({
      value: room.length,
      origin: room.lengthOrigin,
      packet,
      cites,
    });
    const width = groundAxis({
      value: room.width,
      origin: room.widthOrigin,
      packet,
      cites,
    });
    if (!length || !width) {
      continue;
    }
    const height = groundAxis({
      value: room.height,
      origin: room.heightOrigin,
      packet,
      cites,
    });
    const unit = room.unit.trim() || preferredUnit;
    rooms.push({
      areaId,
      length: length.value,
      width: width.value,
      height: height?.value ?? null,
      unit,
      lengthOrigin: length.origin,
      widthOrigin: width.origin,
      heightOrigin: height?.origin ?? null,
      requiresReview:
        length.origin === "ESTIMATED" ||
        width.origin === "ESTIMATED" ||
        height?.origin === "ESTIMATED",
      cites,
    });
  }
  return rooms;
}

export function mockDimensions(packet: EvidencePacket): DimensionOutput {
  return {
    rooms: packet.areas.map((area) => ({
      areaId: area.id,
      length: "12",
      width: "14",
      height: "8",
      unit: "ft",
      lengthOrigin: "estimated" as const,
      widthOrigin: "estimated" as const,
      heightOrigin: "estimated" as const,
      cites: {
        transcriptSegmentIds: packet.segments[0] ? [packet.segments[0].id] : [],
        evidenceIds: packet.frames[0] ? [packet.frames[0].id] : [],
        measurementIds: [],
        noteIds: [],
      },
    })),
  };
}

export function mockDimensionNote(): string {
  return `${mockBanner}. Sample room size only.`;
}
