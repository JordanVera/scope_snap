import type { EvidencePacket } from "./packet";
import type { Cites } from "./schemas";

export const fixtureNames = [
  "kitchen",
  "bathroom",
  "flooring",
  "whole-home-paint",
  "office-buildout",
  "commercial-tenant",
] as const;

export type FixtureName = (typeof fixtureNames)[number];

const requiredTitle: Record<FixtureName, string> = {
  kitchen: "Replace the dishwasher",
  bathroom: "Set the vanity",
  flooring: "Install the flooring",
  "whole-home-paint": "Paint the walls",
  "office-buildout": "Build the offices",
  "commercial-tenant": "Patch the demising wall",
};

export function fixturePacket(name: FixtureName): EvidencePacket {
  return {
    walkthroughId: `walkthrough-${name}`,
    durationMs: 4000,
    areas: [{ id: `area-${name}`, label: name }],
    markers: [],
    frames: [{ id: `frame-${name}`, offsetMs: 2000 }],
    segments: [
      {
        id: `seg-${name}`,
        text: `We need to ${requiredTitle[name].toLowerCase()}. The opening is 400 square feet.`,
        startMs: 0,
        endMs: 4000,
      },
    ],
    evidenceIds: [`frame-${name}`],
    notes: [],
    measurements: [
      { id: `measure-${name}`, areaId: `area-${name}`, quantity: "12.5", unit: "ft" },
      { id: `measure-${name}-b`, areaId: `area-${name}`, quantity: "10", unit: "ft" },
    ],
    dimensions: [],
    answers: [],
    frameCount: 1,
  };
}

export function fixtureModelOutput(name: FixtureName): {
  items: { title: string; detail: string; areaId: string | null; quantity: string | null; unit: string | null; cites: Cites }[];
  questions: { body: string; reason: string; critical: boolean; cites: Cites }[];
} {
  const title = requiredTitle[name];
  const cites: Cites = {
    transcriptSegmentIds: [`seg-${name}`],
    evidenceIds: [`frame-${name}`],
    measurementIds: [],
    noteIds: [],
  };
  return {
    items: [
      {
        title,
        detail: "Spoken by the contractor.",
        areaId: `area-${name}`,
        quantity: "400",
        unit: "sq ft",
        cites,
      },
      {
        title,
        detail: "Duplicate of the same line.",
        areaId: `area-${name}`,
        quantity: null,
        unit: null,
        cites: { ...cites, evidenceIds: ["missing-photo"] },
      },
    ],
    questions: [
      {
        body: "Does the existing fixture stay?",
        reason: "Keeping it changes the scope.",
        critical: true,
        cites,
      },
    ],
  };
}

export function requiredWork(name: FixtureName): string {
  return requiredTitle[name];
}
