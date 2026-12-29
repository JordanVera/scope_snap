export type PacketMeasurement = {
  id: string;
  areaId: string | null;
  quantity: string;
  unit: string;
};

export type PacketSegment = {
  id: string;
  text: string;
  /** Milliseconds on the walkthrough timeline, not on one audio file. */
  startMs: number;
  endMs: number;
  /** The confirmed room being narrated, when a person has confirmed rooms. */
  areaId?: string | null;
};

/** A room label chosen by hand on the phone, placed on the walkthrough timeline. */
export type PacketMarker = {
  areaId: string;
  label: string;
  atMs: number;
};

export type PacketFrame = {
  id: string;
  offsetMs: number | null;
};

export type PacketRoomDimension = {
  areaId: string;
  length: string;
  width: string;
  height: string | null;
  unit: string;
  lengthOrigin: "STATED" | "MEASURED" | "ESTIMATED";
  widthOrigin: "STATED" | "MEASURED" | "ESTIMATED";
  heightOrigin: "STATED" | "MEASURED" | "ESTIMATED" | null;
  requiresReview: boolean;
};

export type EvidencePacket = {
  walkthroughId: string;
  durationMs: number;
  areas: { id: string; label: string }[];
  markers: PacketMarker[];
  frames: PacketFrame[];
  segments: PacketSegment[];
  evidenceIds: string[];
  notes: { id: string; body: string; areaId: string | null }[];
  measurements: PacketMeasurement[];
  dimensions: PacketRoomDimension[];
  answers: { questionId: string; body: string }[];
  frameCount: number;
};

export type PacketIds = {
  areaIds: ReadonlySet<string>;
  segmentIds: ReadonlySet<string>;
  evidenceIds: ReadonlySet<string>;
  noteIds: ReadonlySet<string>;
  measurementIds: ReadonlySet<string>;
};

export function packetIds(packet: EvidencePacket): PacketIds {
  return {
    areaIds: new Set(packet.areas.map((area) => area.id)),
    segmentIds: new Set(packet.segments.map((segment) => segment.id)),
    evidenceIds: new Set(packet.evidenceIds),
    noteIds: new Set(packet.notes.map((note) => note.id)),
    measurementIds: new Set(packet.measurements.map((measurement) => measurement.id)),
  };
}
