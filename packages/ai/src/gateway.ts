import { generateText, Output, transcribe } from "ai";
import type { ZodType } from "zod";
import type { StructuredProvider, TranscriptionProvider, TranscriptDraft } from "./provider";

function usageOf(usage: { inputTokens?: number; outputTokens?: number } | undefined, modelId: string) {
  return {
    modelId,
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
  };
}

function segmentsOf(result: {
  text: string;
  segments?: { startSecond: number; endSecond: number; text: string }[];
}): TranscriptDraft["segments"] {
  if (!result.segments || result.segments.length === 0) {
    return [
      {
        startMs: 0,
        endMs: 0,
        text: result.text,
        speakerLabel: null,
      },
    ];
  }
  return result.segments.map((segment) => ({
    startMs: Math.round(segment.startSecond * 1000),
    endMs: Math.round(segment.endSecond * 1000),
    text: segment.text,
    speakerLabel: null,
  }));
}

export function createGatewayTranscription(): TranscriptionProvider {
  return {
    async transcribe(input) {
      const azure =
        input.model === "microsoft/mai-transcribe-2"
          ? {
              timestamps: "word",
              transcribeStyle: "verbatim",
              phraseList: { phrases: input.phrases },
            }
          : undefined;
      const result = await transcribe({
        model: input.model,
        audio: input.audio,
        providerOptions: {
          ...(azure ? { azure } : {}),
          ...(input.byok ? { gateway: { byok: input.byok } } : {}),
        },
      });
      return {
        text: result.text,
        language: result.language ?? null,
        segments: segmentsOf(result),
        modelId: input.model,
      };
    },
  };
}

export function createGatewayStructured(): StructuredProvider {
  return {
    async generate<T>(input: {
      model: string;
      fallbackModel: string | null;
      schema: ZodType<T>;
      system: string;
      user: string;
      images?: { mediaType: string; data: Uint8Array }[];
      byok?: Record<string, { apiKey: string }[]>;
    }) {
      const content =
        input.images && input.images.length > 0
          ? [
              { type: "text" as const, text: input.user },
              ...input.images.map((image) => ({
                type: "file" as const,
                data: image.data,
                mediaType: image.mediaType,
              })),
            ]
          : input.user;
      const gateway: { models?: string[]; byok?: Record<string, { apiKey: string }[]> } = {};
      if (input.byok && Object.keys(input.byok).length > 0) {
        gateway.byok = input.byok;
      } else if (input.fallbackModel) {
        gateway.models = [input.fallbackModel];
      }
      const result = await generateText({
        model: input.model,
        system: input.system,
        messages: [{ role: "user", content }],
        output: Output.object({ schema: input.schema }),
        providerOptions: Object.keys(gateway).length > 0 ? { gateway } : undefined,
      });
      if (result.output == null) {
        throw new Error("The model returned no structured output.");
      }
      const served = result.response.modelId || input.model;
      return {
        value: result.output,
        usage: usageOf(result.usage, served),
      };
    },
  };
}
