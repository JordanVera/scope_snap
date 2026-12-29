import { mockBanner } from "./catalog";
import type { EvidencePacket } from "./packet";
import type { TranscriptDraft } from "./provider";
import type {
  GapOutput,
  ObservationOutput,
  QuestionOutput,
  RatesOutput,
  ScopeOutput,
} from "./schemas";

export function mockTranscript(): TranscriptDraft {
  return {
    text: `${mockBanner}. The contractor described the room. This sample has no price.`,
    language: "en",
    segments: [
      {
        startMs: 0,
        endMs: 1000,
        text: `${mockBanner}. The contractor described the room.`,
        speakerLabel: null,
      },
    ],
    modelId: "mock",
  };
}

export function mockObservations(packet: EvidencePacket): ObservationOutput {
  const areaId = packet.areas[0]?.id ?? null;
  return {
    observations: [
      {
        kind: "SUGGESTION",
        body: `${mockBanner}. Sample observation only.`,
        areaId,
        cites: {
          transcriptSegmentIds: packet.segments[0] ? [packet.segments[0].id] : [],
          evidenceIds: [],
          measurementIds: [],
          noteIds: [],
        },
      },
    ],
  };
}

export function mockScope(packet: EvidencePacket): ScopeOutput {
  const areaId = packet.areas[0]?.id ?? null;
  return {
    items: [
      {
        title: `${mockBanner}`,
        detail: "Sample scope. Not a finished estimate.",
        areaId,
        quantity: null,
        unit: null,
        surface: null,
        cites: {
          transcriptSegmentIds: packet.segments[0] ? [packet.segments[0].id] : [],
          evidenceIds: [],
          measurementIds: [],
          noteIds: [],
        },
      },
    ],
  };
}

export function mockQuestions(): QuestionOutput {
  return { questions: [] };
}

export function mockGaps(): GapOutput {
  return { gaps: [] };
}

export function mockRates(
  items: { id: string; unit: string | null }[],
  locality: string | null,
): RatesOutput {
  return {
    finishTier: "standard",
    locality,
    items: items.map((item) => ({
      scopeItemId: item.id,
      unit: item.unit && item.unit.length > 0 ? item.unit : "ea",
      basis: item.unit?.toLowerCase().includes("sf") || item.unit?.toLowerCase().includes("sq")
        ? "SF"
        : item.unit?.toLowerCase().includes("lf") || item.unit?.toLowerCase() === "ft"
          ? "LF"
          : "EA",
      standardUnitPrice: "1.00",
      highEndUnitPrice: "2.00",
    })),
  };
}
