export type PacketMeasurement = {
  id: string;
  areaId: string | null;
  quantity: string;
  unit: string;
};

export type PacketSegment = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
};

export type EvidencePacket = {
  walkthroughId: string;
  areas: { id: string; label: string }[];
  segments: PacketSegment[];
  evidenceIds: string[];
  notes: { id: string; body: string; areaId: string | null }[];
  measurements: PacketMeasurement[];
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
