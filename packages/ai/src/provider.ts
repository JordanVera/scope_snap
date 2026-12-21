import type { z } from "zod";

export type TranscriptDraft = {
  text: string;
  language: string | null;
  segments: {
    startMs: number;
    endMs: number;
    text: string;
    speakerLabel: string | null;
  }[];
  modelId: string;
};

export interface TranscriptionProvider {
  transcribe(input: {
    audio: Uint8Array;
    mediaType: string;
    phrases: string[];
    model: string;
    byok?: Record<string, { apiKey: string }[]>;
  }): Promise<TranscriptDraft>;
}

export type GenerationUsage = {
  modelId: string;
  inputTokens: number;
  outputTokens: number;
};

export interface StructuredProvider {
  generate<T>(input: {
    model: string;
    fallbackModel: string | null;
    schema: z.ZodType<T>;
    system: string;
    user: string;
    images?: { mediaType: string; data: Uint8Array }[];
    byok?: Record<string, { apiKey: string }[]>;
  }): Promise<{ value: T; usage: GenerationUsage }>;
}
