import { promptVersion } from "./catalog";
import { reviewChecks, type ScopeCheckDraft } from "./checks";
import { citeCount, groundCites, knownArea } from "./grounding";
import type { EvidencePacket } from "./packet";
import { packetIds } from "./packet";
import { classifyQuantity, type QuantityDecision } from "./quantity";
import type { StructuredProvider } from "./provider";
import {
  gapPrompt,
  observePrompt,
  questionPrompt,
  scopePrompt,
  verifierPrompt,
} from "./prompts";
import {
  gapOutputSchema,
  observationOutputSchema,
  questionOutputSchema,
  scopeOutputSchema,
  verifierOutputSchema,
  type Cites,
} from "./schemas";
import { mockGaps, mockObservations, mockQuestions, mockScope } from "./mock";

export type DraftObservation = {
  kind: "FACT" | "ASSUMPTION" | "SUGGESTION";
  body: string;
  areaId: string | null;
  cites: Cites;
  requiresReview: boolean;
};

export type DraftItem = {
  title: string;
  detail: string;
  areaId: string | null;
  cites: Cites;
  quantity: QuantityDecision;
  surface: "floor" | "walls" | "ceiling" | "perimeter" | "count" | "explicit" | null;
};

export type DraftQuestion = {
  body: string;
  reason: string;
  critical: boolean;
  cites: Cites;
};

export type DraftGap = {
  title: string;
  detail: string;
  areaId: string | null;
  cites: Cites;
};

export type ScopeDraft = {
  mock: boolean;
  promptVersion: string;
  modelId: string | null;
  observations: DraftObservation[];
  items: DraftItem[];
  questions: DraftQuestion[];
  gaps: DraftGap[];
  checks: ScopeCheckDraft[];
  inputTokens: number;
  outputTokens: number;
  droppedUnknown: number;
};

function emptyCites(): Cites {
  return { transcriptSegmentIds: [], evidenceIds: [], measurementIds: [], noteIds: [] };
}

export function assembleDraft(input: {
  packet: EvidencePacket;
  mock: boolean;
  modelId: string | null;
  observations: DraftObservation[];
  items: DraftItem[];
  questions: DraftQuestion[];
  gaps: DraftGap[];
  droppedUnknown: number;
  inputTokens: number;
  outputTokens: number;
}): ScopeDraft {
  const checks = reviewChecks({
    items: input.items.map((item) => ({
      title: item.title,
      areaId: item.areaId,
      quantity: item.quantity.quantity,
      requiresReview: item.quantity.requiresReview,
    })),
    measurements: input.packet.measurements,
    questions: input.questions.map((question) => ({
      body: question.body,
      critical: question.critical,
      status: "OPEN" as const,
    })),
    assumptions: input.observations
      .filter((observation) => observation.kind === "ASSUMPTION")
      .map((observation) => ({ body: observation.body, reviewState: "SUGGESTED" as const })),
    droppedUnknown: input.droppedUnknown,
  });
  return {
    mock: input.mock,
    promptVersion,
    modelId: input.modelId,
    observations: input.observations,
    items: input.items,
    questions: input.questions,
    gaps: input.gaps,
    checks,
    inputTokens: input.inputTokens,
    outputTokens: input.outputTokens,
    droppedUnknown: input.droppedUnknown,
  };
}

function fromModel(packet: EvidencePacket, raw: {
  observations: { kind: "FACT" | "ASSUMPTION" | "SUGGESTION"; body: string; areaId: string | null; cites: Cites }[];
  items: { title: string; detail: string; areaId: string | null; quantity: string | null; unit: string | null; surface?: "floor" | "walls" | "ceiling" | "perimeter" | "count" | "explicit" | null; cites: Cites }[];
  questions: { body: string; reason: string; critical: boolean; cites: Cites }[];
  gaps: { title: string; detail: string; areaId: string | null; cites: Cites }[];
}, modelId: string | null, mock: boolean, tokens: { input: number; output: number }): ScopeDraft {
  const ids = packetIds(packet);
  let droppedUnknown = 0;
  const observations = raw.observations.map((observation) => {
    const grounded = groundCites(observation.cites, ids);
    droppedUnknown += grounded.dropped;
    const areaId = knownArea(observation.areaId, ids);
    return {
      kind: observation.kind,
      body: observation.body,
      areaId,
      cites: grounded.cites,
      requiresReview: observation.kind !== "FACT" || citeCount(grounded.cites) === 0,
    };
  });
  const items = raw.items.map((item) => {
    const grounded = groundCites(item.cites, ids);
    droppedUnknown += grounded.dropped;
    const quantity = classifyQuantity({
      quantity: item.quantity,
      unit: item.unit,
      cites: grounded.cites,
      segments: packet.segments,
      measurements: packet.measurements,
      evidenceIds: packet.evidenceIds,
      title: item.title,
      surface: item.surface ?? null,
    });
    return {
      title: item.title,
      detail: item.detail,
      areaId: knownArea(item.areaId, ids),
      cites: grounded.cites,
      quantity: citeCount(grounded.cites) === 0 ? { ...quantity, requiresReview: true, origin: quantity.origin === "MISSING" ? "MISSING" as const : quantity.origin } : quantity,
      surface: item.surface ?? null,
    };
  });
  const questions = raw.questions.map((question) => {
    const grounded = groundCites(question.cites, ids);
    droppedUnknown += grounded.dropped;
    return { ...question, cites: grounded.cites };
  });
  const gaps = raw.gaps.map((gap) => {
    const grounded = groundCites(gap.cites, ids);
    droppedUnknown += grounded.dropped;
    return { ...gap, areaId: knownArea(gap.areaId, ids), cites: grounded.cites };
  });
  return assembleDraft({
    packet,
    mock,
    modelId,
    observations,
    items,
    questions,
    gaps,
    droppedUnknown,
    inputTokens: tokens.input,
    outputTokens: tokens.output,
  });
}

export function draftFromMock(packet: EvidencePacket): ScopeDraft {
  const observations = mockObservations(packet);
  const items = mockScope(packet);
  return fromModel(
    packet,
    {
      observations: observations.observations,
      items: items.items,
      questions: mockQuestions().questions,
      gaps: mockGaps().gaps,
    },
    "mock",
    true,
    { input: 0, output: 0 },
  );
}

export async function draftFromProvider(input: {
  packet: EvidencePacket;
  generatorModelId: string;
  verifierModelId: string | null;
  fallbackModelId: string;
  provider: StructuredProvider;
  images?: { mediaType: string; data: Uint8Array }[];
  byok?: Record<string, { apiKey: string }[]>;
}): Promise<ScopeDraft> {
  let inputTokens = 0;
  let outputTokens = 0;
  let modelId = input.generatorModelId;

  const observe = observePrompt(input.packet);
  const observed = await input.provider.generate({
    model: input.generatorModelId,
    fallbackModel: input.fallbackModelId,
    schema: observationOutputSchema,
    system: observe.system,
    user: observe.user,
    images: input.images,
    byok: input.byok,
  });
  inputTokens += observed.usage.inputTokens;
  outputTokens += observed.usage.outputTokens;
  modelId = observed.usage.modelId;

  const scope = scopePrompt(input.packet);
  const scoped = await input.provider.generate({
    model: modelId,
    fallbackModel: input.fallbackModelId,
    schema: scopeOutputSchema,
    system: scope.system,
    user: scope.user,
    images: input.images,
    byok: input.byok,
  });
  inputTokens += scoped.usage.inputTokens;
  outputTokens += scoped.usage.outputTokens;

  const questions = questionPrompt(input.packet);
  const asked = await input.provider.generate({
    model: modelId,
    fallbackModel: input.fallbackModelId,
    schema: questionOutputSchema,
    system: questions.system,
    user: questions.user,
    byok: input.byok,
  });
  inputTokens += asked.usage.inputTokens;
  outputTokens += asked.usage.outputTokens;

  const gaps = gapPrompt(input.packet);
  const found = await input.provider.generate({
    model: modelId,
    fallbackModel: input.fallbackModelId,
    schema: gapOutputSchema,
    system: gaps.system,
    user: gaps.user,
    byok: input.byok,
  });
  inputTokens += found.usage.inputTokens;
  outputTokens += found.usage.outputTokens;

  let draft = fromModel(
    input.packet,
    {
      observations: observed.value.observations,
      items: scoped.value.items,
      questions: asked.value.questions,
      gaps: found.value.gaps,
    },
    modelId,
    false,
    { input: inputTokens, output: outputTokens },
  );

  if (input.verifierModelId && input.verifierModelId !== modelId) {
    const check = verifierPrompt(JSON.stringify({
      items: draft.items.map((item) => ({ title: item.title, quantity: item.quantity.quantity })),
      questions: draft.questions.map((question) => question.body),
    }));
    const verified = await input.provider.generate({
      model: input.verifierModelId,
      fallbackModel: null,
      schema: verifierOutputSchema,
      system: check.system,
      user: check.user,
      byok: input.byok,
    });
    draft = {
      ...draft,
      inputTokens: draft.inputTokens + verified.usage.inputTokens,
      outputTokens: draft.outputTokens + verified.usage.outputTokens,
      items: draft.items.map((item) => {
        const hit = verified.value.violations.some((violation) => violation.itemTitle === item.title);
        if (!hit) {
          return item;
        }
        return { ...item, quantity: { ...item.quantity, requiresReview: true } };
      }),
    };
  }

  return draft;
}

export function citesOrEmpty(cites: Cites | undefined): Cites {
  return cites ?? emptyCites();
}
