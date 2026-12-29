import { z } from "zod";
import { idSchema } from "./commercial";

const decimalStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, "Expected a base-10 decimal string");

export const aiPresetSchema = z.enum(["accuracy", "balanced", "fast"]);
export const aiStageSchema = z.enum([
  "transcribe",
  "rooms",
  "dimensions",
  "observe",
  "scope",
  "clarify",
  "gaps",
  "rates",
  "checks",
]);

const keyActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set"), value: z.string().min(8).max(400) }),
  z.object({ action: z.literal("clear") }),
]);

export const aiSettingsUpdateSchema = z.object({
  preset: aiPresetSchema,
  transcriptionModelId: z.string().min(1).max(120).nullable(),
  scopeModelId: z.string().min(1).max(120).nullable(),
  allowNonZdr: z.boolean(),
  extraPhrases: z.string().max(2000),
  openai: keyActionSchema.optional(),
  anthropic: keyActionSchema.optional(),
  google: keyActionSchema.optional(),
  azure: keyActionSchema.optional(),
});

export const scopeReviewInputSchema = z.object({
  walkthroughId: idSchema,
});

const evidenceRevisionSchema = z.number().int().min(0).max(2_147_483_647);

export const submitEvidenceRevisionSchema = scopeReviewInputSchema.extend({
  expectedRevision: evidenceRevisionSchema,
});

export const scopePrepareSchema = z.object({
  walkthroughId: idSchema,
  startStage: aiStageSchema.nullable(),
});

export const scopeItemEditSchema = z.object({
  id: idSchema,
  title: z.string().trim().min(1).max(200),
  detail: z.string().trim().max(4000),
  quantity: decimalStringSchema.nullable(),
  unit: z.string().trim().max(32).nullable(),
});

export const transcriptCorrectionSchema = z.object({
  segmentId: idSchema,
  text: z.string().trim().min(1).max(4000),
});

export const answerQuestionSchema = z.object({
  questionId: idSchema,
  body: z.string().trim().min(1).max(4000),
});

export const roomTimeRangeSchema = z
  .object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().min(1),
  })
  .refine((range) => range.endMs > range.startMs, "A range must end after it starts.");

export const roomsReviewInputSchema = z.object({
  walkthroughId: idSchema,
});

export const roomsConfirmSchema = z.object({
  walkthroughId: idSchema,
  /** The final list. A room that is not listed is rejected. A new id adds a room by hand. */
  rooms: z
    .array(
      z.object({
        id: idSchema,
        name: z.string().trim().min(1).max(80),
        ranges: z.array(roomTimeRangeSchema).max(50),
      }),
    )
    .max(40),
});

export const roomProposalSchema = z.object({
  id: idSchema,
  name: z.string(),
  modelName: z.string(),
  confidence: z.number().int().min(0).max(100),
  announcedByVoice: z.boolean(),
  needsReview: z.boolean(),
  status: z.enum(["PROPOSED", "CONFIRMED", "REJECTED"]),
  ranges: z.array(roomTimeRangeSchema),
  durationMs: z.number().int().min(0),
  areaId: idSchema.nullable(),
  /** The first words that announced the room. Null when the room was seen but not announced. */
  announcement: z.string().nullable(),
  /** A short-lived signed link to one frame from the room, or null when none exists or storage is off. */
  thumbnailUrl: z.string().nullable(),
});

export const roomsReviewSchema = z.object({
  walkthroughId: idSchema,
  mock: z.boolean(),
  canConfirm: z.boolean(),
  durationMs: z.number().int().min(0),
  state: z.enum(["none", "awaiting_confirmation", "confirmed"]),
  rooms: z.array(roomProposalSchema),
});

export const pipelinePhaseSchema = z.enum([
  "preparing_media",
  "finding_rooms",
  "awaiting_rooms",
  "drafting_scope",
  "ready_for_review",
  "failed",
  "not_started",
]);

const citeSchema = z.object({
  kind: z.enum([
    "TRANSCRIPT",
    "EVIDENCE",
    "MEASUREMENT",
    "USER_NOTE",
    "EXTRACTED_OBSERVATION",
  ]),
  id: idSchema,
});

export const scopeReviewSchema = z.object({
  walkthroughId: idSchema,
  projectId: idSchema,
  evidenceRevision: evidenceRevisionSchema,
  processedEvidenceRevision: evidenceRevisionSchema,
  mock: z.boolean(),
  processingConfigured: z.boolean(),
  gatewayConfigured: z.boolean(),
  canEdit: z.boolean(),
  pipeline: z.object({
    phase: pipelinePhaseSchema,
    label: z.string(),
  }),
  run: z
    .object({
      generation: z.number().int(),
      evidenceRevision: evidenceRevisionSchema,
      status: z.enum(["pending", "succeeded", "failed"]),
      mock: z.boolean(),
    })
    .nullable(),
  stages: z.array(
    z.object({
      stage: aiStageSchema,
      label: z.string(),
      status: z.enum(["pending", "succeeded", "failed", "not_started"]),
    }),
  ),
  transcript: z
    .object({
      mock: z.boolean(),
      originalText: z.string(),
      segments: z.array(
        z.object({
          id: idSchema,
          revision: z.number().int(),
          startMs: z.number().int(),
          endMs: z.number().int(),
          text: z.string(),
        }),
      ),
    })
    .nullable(),
  observations: z.array(
    z.object({
      id: idSchema,
      kind: z.enum(["FACT", "ASSUMPTION", "SUGGESTION"]),
      reviewState: z.enum(["SUGGESTED", "APPROVED", "REJECTED", "EDITED"]),
      requiresReview: z.boolean(),
      evidenceRemoved: z.boolean(),
      body: z.string(),
      modelBody: z.string(),
    }),
  ),
  sections: z.array(
    z.object({
      id: idSchema,
      name: z.string(),
      items: z.array(
        z.object({
          id: idSchema,
          title: z.string(),
          detail: z.string(),
          modelTitle: z.string(),
          reviewState: z.enum(["SUGGESTED", "APPROVED", "REJECTED", "EDITED"]),
          requiresReview: z.boolean(),
          evidenceRemoved: z.boolean(),
          quantity: decimalStringSchema.nullable(),
          unit: z.string().nullable(),
          quantityOrigin: z.enum(["STATED", "MEASURED", "MISSING", "DERIVED", "ESTIMATED"]),
          cites: z.array(citeSchema),
        }),
      ),
    }),
  ),
  questions: z.array(
    z.object({
      id: idSchema,
      body: z.string(),
      reason: z.string(),
      critical: z.boolean(),
      status: z.enum(["OPEN", "ANSWERED", "DISMISSED"]),
      answer: z.string().nullable(),
      evidenceRemoved: z.boolean(),
    }),
  ),
  gaps: z.array(
    z.object({
      id: idSchema,
      title: z.string(),
      detail: z.string(),
      reviewState: z.enum(["SUGGESTED", "APPROVED", "REJECTED", "EDITED"]),
      evidenceRemoved: z.boolean(),
    }),
  ),
  checks: z.array(
    z.object({
      code: z.string(),
      message: z.string(),
    }),
  ),
});

export const aiSettingsViewSchema = z.object({
  preset: aiPresetSchema,
  transcriptionModelId: z.string().nullable(),
  scopeModelId: z.string().nullable(),
  allowNonZdr: z.boolean(),
  extraPhrases: z.string(),
  gatewayConfigured: z.boolean(),
  secretsConfigured: z.boolean(),
  canManage: z.boolean(),
  keys: z.object({
    openai: z.string().nullable(),
    anthropic: z.string().nullable(),
    google: z.string().nullable(),
    azure: z.string().nullable(),
  }),
  transcriptionChoices: z.array(
    z.object({ id: z.string(), zdr: z.enum(["all", "none"]) }),
  ),
  scopeChoices: z.array(z.string()),
});

export type ScopeReview = z.infer<typeof scopeReviewSchema>;
export type RoomsReview = z.infer<typeof roomsReviewSchema>;
export type RoomProposalView = z.infer<typeof roomProposalSchema>;
export type RoomsConfirm = z.infer<typeof roomsConfirmSchema>;
export type PipelinePhase = z.infer<typeof pipelinePhaseSchema>;
export type AiSettingsView = z.infer<typeof aiSettingsViewSchema>;
