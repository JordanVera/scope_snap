import { describe, expect, it } from "vitest";
import {
  classifyQuantity,
  decryptSecret,
  draftFromMock,
  encryptSecret,
  fixtureModelOutput,
  fixtureNames,
  fixturePacket,
  groundCites,
  mockBanner,
  mockTranscript,
  packetIds,
  requiredWork,
  resolveModels,
  reviewChecks,
  shouldSkipStage,
  stagesFrom,
  ModelNotAllowedError,
} from "./index";
import { assembleDraft } from "./draft";

describe("model catalog", () => {
  it("uses a zero-retention transcription model and the free-tier scope model", () => {
    const resolved = resolveModels({ preset: "accuracy", allowNonZdr: false });
    expect(resolved.transcriptionModelId).toBe("microsoft/mai-transcribe-2");
    expect(resolved.generatorModelId).toBe("alibaba/qwen3.8-omni-flash");
    expect(resolved.fallbackModelId).toBe("alibaba/qwen3.8-omni-flash");
    expect(resolved.verifierModelId).toBeNull();
    expect(resolved.transcriptionNeedsWav).toBe(true);
    for (const preset of ["balanced", "fast"] as const) {
      const other = resolveModels({ preset, allowNonZdr: false });
      expect(other.generatorModelId).toBe("alibaba/qwen3.8-omni-flash");
      expect(other.fallbackModelId).toBe("alibaba/qwen3.8-omni-flash");
    }
  });

  it("rejects a non-retention transcription model until the company opts in", () => {
    expect(() =>
      resolveModels({
        preset: "accuracy",
        allowNonZdr: false,
        transcriptionModelId: "openai/gpt-transcribe",
      }),
    ).toThrow(ModelNotAllowedError);
    const opted = resolveModels({
      preset: "accuracy",
      allowNonZdr: true,
      transcriptionModelId: "openai/gpt-transcribe",
    });
    expect(opted.transcriptionModelId).toBe("openai/gpt-transcribe");
  });

  it("rejects a model id that is not on the allowlist", () => {
    expect(() =>
      resolveModels({
        preset: "fast",
        allowNonZdr: true,
        scopeModelId: "openai/gpt-3.5-turbo",
      }),
    ).toThrow(ModelNotAllowedError);
  });
});

describe("checkpoints", () => {
  it("skips a succeeded stage with the same input and reruns a failed one", () => {
    expect(shouldSkipStage({ status: "succeeded", inputHash: "a", nextHash: "a" })).toBe(
      true,
    );
    expect(shouldSkipStage({ status: "succeeded", inputHash: "a", nextHash: "b" })).toBe(
      false,
    );
    expect(shouldSkipStage({ status: "failed", inputHash: "a", nextHash: "a" })).toBe(
      false,
    );
  });

  it("does not transcribe again when the rerun starts at observations", () => {
    expect(stagesFrom("observe")).not.toContain("transcribe");
    expect(stagesFrom("transcribe")[0]).toBe("transcribe");
  });

  it("still reruns a failed drafting stage and skips one that already succeeded", () => {
    expect(stagesFrom("scope")).toEqual(["scope", "clarify", "gaps", "rates", "checks"]);
    expect(shouldSkipStage({ status: "succeeded", inputHash: "same", nextHash: "same" })).toBe(true);
    expect(shouldSkipStage({ status: "failed", inputHash: "same", nextHash: "same" })).toBe(false);
  });

  it("keeps a finished generation in place until someone asks to run again", async () => {
    const { planAiRun } = await import("./index");
    expect(
      planAiRun({
        hasPending: true,
        latestGeneration: 1,
        requestedStart: null,
        failedStage: null,
      }).kind,
    ).toBe("busy");
    expect(
      planAiRun({
        hasPending: false,
        latestGeneration: 1,
        requestedStart: "observe",
        failedStage: null,
      }),
    ).toEqual({ kind: "start", generation: 2, start: "observe" });
    expect(
      planAiRun({
        hasPending: false,
        latestGeneration: 2,
        requestedStart: null,
        failedStage: "scope",
      }),
    ).toEqual({ kind: "start", generation: 2, start: "scope" });
  });
});

describe("grounding and quantities", () => {
  it("drops evidence ids that were not in the packet", () => {
    const ids = packetIds(fixturePacket("kitchen"));
    const grounded = groundCites(
      {
        transcriptSegmentIds: ["seg-kitchen", "invented"],
        evidenceIds: ["missing-photo"],
        measurementIds: [],
        noteIds: [],
      },
      ids,
    );
    expect(grounded.cites.transcriptSegmentIds).toEqual(["seg-kitchen"]);
    expect(grounded.cites.evidenceIds).toEqual([]);
    expect(grounded.dropped).toBe(2);
  });

  it("keeps a stated quantity only when the cited words contain that number", () => {
    const packet = fixturePacket("bathroom");
    const stated = classifyQuantity({
      quantity: "400",
      unit: "sq ft",
      cites: {
        transcriptSegmentIds: ["seg-bathroom"],
        evidenceIds: [],
        measurementIds: [],
        noteIds: [],
      },
      segments: packet.segments,
      measurements: packet.measurements,
    });
    expect(stated.origin).toBe("STATED");
    expect(stated.quantity).toBe("400");

    const invented = classifyQuantity({
      quantity: "168",
      unit: "sq ft",
      cites: {
        transcriptSegmentIds: ["seg-bathroom"],
        evidenceIds: [],
        measurementIds: [],
        noteIds: [],
      },
      segments: packet.segments,
      measurements: packet.measurements,
    });
    expect(invented.origin).toBe("MISSING");
    expect(invented.quantity).toBeNull();
    expect(invented.requiresReview).toBe(true);
  });

  it("grounds spoken number words in the cited transcript", () => {
    const packet = fixturePacket("bathroom");
    packet.segments[0]!.text = "Paint two doors, a pair of windows, both closets, a couple of vents, and a dozen outlets.";
    const cites = {
      transcriptSegmentIds: ["seg-bathroom"],
      evidenceIds: [],
      measurementIds: [],
      noteIds: [],
    };
    const two = classifyQuantity({
      quantity: "2",
      unit: "ea",
      cites,
      segments: packet.segments,
      measurements: packet.measurements,
      title: "Paint door trim",
      surface: "count",
    });
    expect(two).toMatchObject({ quantity: "2", origin: "STATED", requiresReview: false });

    const dozen = classifyQuantity({
      quantity: "12",
      unit: "ea",
      cites,
      segments: packet.segments,
      measurements: packet.measurements,
      title: "Replace outlets",
      surface: "count",
    });
    expect(dozen.origin).toBe("STATED");
    expect(dozen.quantity).toBe("12");
  });

  it("keeps a stated each job as quantity 1 when no count was spoken", () => {
    const packet = fixturePacket("kitchen");
    packet.segments[0]!.text = "Remove the contents and reset them.";
    const decision = classifyQuantity({
      quantity: null,
      unit: "ea",
      cites: {
        transcriptSegmentIds: ["seg-kitchen"],
        evidenceIds: [],
        measurementIds: [],
        noteIds: [],
      },
      segments: packet.segments,
      measurements: packet.measurements,
      title: "Remove the contents and reset them",
      surface: "explicit",
    });
    expect(decision).toMatchObject({ quantity: "1", unit: "ea", origin: "STATED" });
  });

  it("does not invent a door count from a stated paint job", () => {
    const packet = fixturePacket("bathroom");
    packet.segments[0]!.text = "Paint the door trim.";
    const decision = classifyQuantity({
      quantity: null,
      unit: "ea",
      cites: {
        transcriptSegmentIds: ["seg-bathroom"],
        evidenceIds: ["frame-bathroom"],
        measurementIds: [],
        noteIds: [],
      },
      segments: packet.segments,
      measurements: packet.measurements,
      evidenceIds: packet.evidenceIds,
      title: "Paint door trim",
      surface: "count",
    });
    expect(decision.origin).toBe("MISSING");
    expect(decision.quantity).toBeNull();
  });

  it("labels a photo count as estimated when nobody stated it", () => {
    const packet = fixturePacket("bathroom");
    packet.segments[0]!.text = "Paint the door trim.";
    const decision = classifyQuantity({
      quantity: "2",
      unit: "ea",
      cites: {
        transcriptSegmentIds: ["seg-bathroom"],
        evidenceIds: ["frame-bathroom"],
        measurementIds: [],
        noteIds: [],
      },
      segments: packet.segments,
      measurements: packet.measurements,
      evidenceIds: packet.evidenceIds,
      title: "Paint door trim",
      surface: "count",
    });
    expect(decision).toMatchObject({
      quantity: "2",
      origin: "ESTIMATED",
      requiresReview: true,
    });
  });

  it("copies a measurement instead of trusting a different model number", () => {
    const packet = fixturePacket("flooring");
    const decision = classifyQuantity({
      quantity: "12.50",
      unit: "ft",
      cites: {
        transcriptSegmentIds: [],
        evidenceIds: [],
        measurementIds: ["measure-flooring"],
        noteIds: [],
      },
      segments: packet.segments,
      measurements: packet.measurements,
    });
    expect(decision.origin).toBe("MEASURED");
    expect(decision.requiresReview).toBe(false);
  });
});

describe("fixtures", () => {
  it("keeps required work, limits duplicates, and keeps the critical question", () => {
    for (const name of fixtureNames) {
      const packet = fixturePacket(name);
      const output = fixtureModelOutput(name);
      const draft = assembleDraft({
        packet,
        mock: false,
        modelId: "fixture",
        observations: [],
        items: output.items.map((item) => ({
          title: item.title,
          detail: item.detail,
          areaId: item.areaId,
          cites: item.cites,
          surface: null,
          quantity: classifyQuantity({
            quantity: item.quantity,
            unit: item.unit,
            cites: item.cites,
            segments: packet.segments,
            measurements: packet.measurements,
          }),
        })),
        questions: output.questions,
        gaps: [],
        droppedUnknown: 1,
        inputTokens: 0,
        outputTokens: 0,
      });
      expect(draft.items.some((item) => item.title === requiredWork(name))).toBe(true);
      expect(
        draft.checks.filter((check) => check.code === "DUPLICATE").length,
      ).toBeLessThanOrEqual(1);
      expect(draft.checks.some((check) => check.code === "CRITICAL_QUESTION")).toBe(true);
      expect(draft.checks.some((check) => check.code === "UNKNOWN_EVIDENCE")).toBe(true);
    }
  });
});

describe("mock adapter", () => {
  it("labels the sample and does not include a price", () => {
    const transcript = mockTranscript();
    expect(transcript.text.startsWith(mockBanner)).toBe(true);
    expect(transcript.modelId).toBe("mock");
    const draft = draftFromMock(fixturePacket("kitchen"));
    expect(draft.mock).toBe(true);
    expect(draft.items[0]?.title).toBe(mockBanner);
    expect(JSON.stringify(draft)).not.toMatch(/unitCost|margin|markup|\$\d/);
  });
});

describe("transcript corrections", () => {
  it("keeps revision 1 when a person edits a span", async () => {
    const { reviseTranscript } = await import("./index");
    const original = [
      {
        id: "seg-1",
        revision: 1,
        sequence: 0,
        startMs: 0,
        endMs: 1000,
        text: "twelve feet",
        speakerLabel: null,
      },
    ];
    const next = reviseTranscript({
      segments: original,
      segmentId: "seg-1",
      text: "12 feet",
    });
    expect(original[0]?.text).toBe("twelve feet");
    expect(original[0]?.revision).toBe(1);
    expect(next[0]?.revision).toBe(2);
    expect(next[0]?.text).toBe("12 feet");
  });
});

describe("secrets", () => {
  it("round-trips a provider key without putting the key in the ciphertext header", () => {
    const key = Buffer.alloc(32, 7).toString("base64");
    const secret = "sk-test-secret-value";
    const sealed = encryptSecret(secret, key);
    expect(sealed.ciphertext.includes(secret)).toBe(false);
    expect(decryptSecret(sealed.ciphertext, sealed.nonce, key)).toBe(secret);
  });
});

describe("conflicts", () => {
  it("flags two measurements of the same unit that are not equal", () => {
    const checks = reviewChecks({
      items: [],
      measurements: [
        { areaId: "kitchen", unit: "ft", quantity: "12.5" },
        { areaId: "kitchen", unit: "ft", quantity: "10" },
      ],
      questions: [],
      assumptions: [],
      droppedUnknown: 0,
    });
    expect(checks.some((check) => check.code === "CONFLICTING_MEASUREMENT")).toBe(true);
  });
});
