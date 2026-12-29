export const aiScopeTaskId = "ai.scope";
export const promptVersion = "2026-12-29.2";
export const imageCap = 24;
export const walkthroughScopeKey = "walkthrough";
export const mockBanner = "Sample — AI is not configured";
export const embeddingModelId = "amazon/titan-embed-text-v2";

export const aiPresets = ["accuracy", "balanced", "fast"] as const;
export type AiPresetName = (typeof aiPresets)[number];

export const aiStages = ["transcribe", "rooms", "dimensions", "observe", "scope", "clarify", "gaps", "rates", "checks"] as const;
export type AiStageName = (typeof aiStages)[number];

export const stageLabels: Record<AiStageName, string> = {
  transcribe: "Transcribing",
  rooms: "Finding rooms",
  dimensions: "Estimating room size",
  observe: "Identifying work",
  scope: "Organizing scope",
  clarify: "Preparing questions",
  gaps: "Finding gaps",
  rates: "Pricing unmatched work",
  checks: "Ready for review",
};

type Retention = "all" | "none";

export type TranscriptionModel = {
  id: string;
  zdr: Retention;
  needsWav: boolean;
};

export type ScopeModel = {
  id: string;
  zdr: Retention;
  role: "generator" | "verifier" | "fallback";
};

export const transcriptionCatalog: Record<string, TranscriptionModel> = {
  "microsoft/mai-transcribe-2": { id: "microsoft/mai-transcribe-2", zdr: "all", needsWav: true },
  "openai/gpt-transcribe": { id: "openai/gpt-transcribe", zdr: "none", needsWav: false },
  "elevenlabs/scribe-v2": { id: "elevenlabs/scribe-v2", zdr: "none", needsWav: false },
};

const freeScopeModelId = "alibaba/qwen3.8-omni-flash";

export const scopeCatalog: Record<string, ScopeModel> = {
  [freeScopeModelId]: { id: freeScopeModelId, zdr: "all", role: "generator" },
  "anthropic/claude-opus-5.5": { id: "anthropic/claude-opus-5.5", zdr: "all", role: "generator" },
  "anthropic/claude-sonnet-5.5": { id: "anthropic/claude-sonnet-5.5", zdr: "all", role: "generator" },
  "anthropic/claude-haiku-5.5": { id: "anthropic/claude-haiku-5.5", zdr: "all", role: "generator" },
  "openai/gpt-5.4": { id: "openai/gpt-5.4", zdr: "all", role: "verifier" },
  "google/gemini-3.7-flash": { id: "google/gemini-3.7-flash", zdr: "all", role: "fallback" },
};

// Free-tier stand-in. The paid preset models stay on the allowlist, and every live preset
// uses the free model until the gateway account can call them.
const presetDefaults: Record<
  AiPresetName,
  { transcription: string; generator: string; verifier: string | null; fallback: string }
> = {
  accuracy: {
    transcription: "microsoft/mai-transcribe-2",
    generator: freeScopeModelId,
    verifier: null,
    fallback: freeScopeModelId,
  },
  balanced: {
    transcription: "microsoft/mai-transcribe-2",
    generator: freeScopeModelId,
    verifier: null,
    fallback: freeScopeModelId,
  },
  fast: {
    transcription: "microsoft/mai-transcribe-2",
    generator: freeScopeModelId,
    verifier: null,
    fallback: freeScopeModelId,
  },
};

/** Dollars per token. Used only when the gateway does not report a cost. */
export const tokenPrices: Record<string, { input: string; output: string }> = {
  "alibaba/qwen3.8-omni-flash": { input: "0.00000015", output: "0.00000047" },
  "anthropic/claude-opus-5.5": { input: "0.000004", output: "0.00002" },
  "anthropic/claude-sonnet-5.5": { input: "0.000002", output: "0.00001" },
  "anthropic/claude-haiku-5.5": { input: "0.0000001", output: "0.0000005" },
  "openai/gpt-5.4": { input: "0.0000025", output: "0.000015" },
  "google/gemini-3.7-flash": { input: "0.00000075", output: "0.00000375" },
};

export type ResolvedModels = {
  preset: AiPresetName;
  transcriptionModelId: string;
  generatorModelId: string;
  verifierModelId: string | null;
  fallbackModelId: string;
  transcriptionNeedsWav: boolean;
};

export class ModelNotAllowedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelNotAllowedError";
  }
}

export function byokForModel(
  modelId: string,
  keys: Partial<Record<"openai" | "anthropic" | "google" | "azure", string>>,
): Record<string, { apiKey: string }[]> | undefined {
  const slot = modelId.startsWith("microsoft/") ? "azure" : modelId.split("/")[0];
  if (slot !== "openai" && slot !== "anthropic" && slot !== "google" && slot !== "azure") {
    return undefined;
  }
  const apiKey = keys[slot];
  if (!apiKey) {
    return undefined;
  }
  return { [slot]: [{ apiKey }] };
}

export function isAiPreset(value: string): value is AiPresetName {
  return (aiPresets as readonly string[]).includes(value);
}

export function resolveModels(input: {
  preset: AiPresetName;
  transcriptionModelId?: string | null;
  scopeModelId?: string | null;
  allowNonZdr: boolean;
}): ResolvedModels {
  const defaults = presetDefaults[input.preset];
  const transcriptionId = input.transcriptionModelId || defaults.transcription;
  const transcription = transcriptionCatalog[transcriptionId];
  if (!transcription) {
    throw new ModelNotAllowedError("That transcription model is not available.");
  }
  if (transcription.zdr !== "all" && !input.allowNonZdr) {
    throw new ModelNotAllowedError(
      "That transcription model does not offer zero data retention. Turn on the retention opt-in before selecting it.",
    );
  }

  const generatorId = input.scopeModelId || defaults.generator;
  const generator = scopeCatalog[generatorId];
  if (!generator || generator.role === "verifier") {
    throw new ModelNotAllowedError("That scope model is not available.");
  }
  if (generator.zdr !== "all" && !input.allowNonZdr) {
    throw new ModelNotAllowedError(
      "That scope model does not offer zero data retention. Turn on the retention opt-in before selecting it.",
    );
  }

  const verifier =
    input.preset === "accuracy" && generator.id !== "openai/gpt-5.4" ? defaults.verifier : null;

  return {
    preset: input.preset,
    transcriptionModelId: transcription.id,
    generatorModelId: generator.id,
    verifierModelId: verifier,
    fallbackModelId: defaults.fallback,
    transcriptionNeedsWav: transcription.needsWav,
  };
}

export function stagesFrom(start: AiStageName): AiStageName[] {
  const index = aiStages.indexOf(start);
  return aiStages.slice(index);
}

export function shouldSkipStage(input: {
  status: "pending" | "succeeded" | "failed";
  inputHash: string;
  nextHash: string;
}): boolean {
  return input.status === "succeeded" && input.inputHash === input.nextHash;
}

export function planAiRun(input: {
  hasPending: boolean;
  latestGeneration: number;
  requestedStart: AiStageName | null;
  failedStage: AiStageName | null;
}): { kind: "busy" } | { kind: "complete" } | { kind: "start"; generation: number; start: AiStageName } {
  if (input.hasPending) {
    return { kind: "busy" };
  }
  if (input.requestedStart) {
    return { kind: "start", generation: input.latestGeneration + 1, start: input.requestedStart };
  }
  if (input.failedStage && input.latestGeneration > 0) {
    return { kind: "start", generation: input.latestGeneration, start: input.failedStage };
  }
  if (input.latestGeneration === 0) {
    return { kind: "start", generation: 1, start: "transcribe" };
  }
  return { kind: "complete" };
}

export function coverageNote(sent: number, total: number): string | null {
  if (total <= sent) {
    return null;
  }
  return `${sent} of ${total} frames sent`;
}
