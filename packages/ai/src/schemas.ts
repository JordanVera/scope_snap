import { z } from "zod";

export const citesSchema = z.object({
  transcriptSegmentIds: z.array(z.string()).default([]),
  evidenceIds: z.array(z.string()).default([]),
  measurementIds: z.array(z.string()).default([]),
  noteIds: z.array(z.string()).default([]),
});

export type Cites = z.infer<typeof citesSchema>;

export const observationOutputSchema = z.object({
  observations: z.array(
    z.object({
      kind: z.enum(["FACT", "ASSUMPTION", "SUGGESTION"]),
      body: z.string().min(1),
      areaId: z.string().nullable(),
      cites: citesSchema,
    }),
  ),
});

export const roomOutputSchema = z.object({
  rooms: z.array(
    z.object({
      name: z.string().min(1).max(120),
      /** 0 to 1. Rounded to a whole percent after the output is checked. */
      confidence: z.number().min(0).max(1),
      announcedByVoice: z.boolean(),
      needsReview: z.boolean(),
      segments: z.array(z.object({ startMs: z.number(), endMs: z.number() })),
      cites: citesSchema,
    }),
  ),
});

export const scopeSurfaceSchema = z.enum([
  "floor",
  "walls",
  "ceiling",
  "perimeter",
  "count",
  "explicit",
]);

export const scopeOutputSchema = z.object({
  items: z.array(
    z.object({
      title: z.string().min(1),
      detail: z.string().default(""),
      areaId: z.string().nullable(),
      quantity: z.string().nullable(),
      unit: z.string().nullable(),
      surface: scopeSurfaceSchema.nullable().optional(),
      cites: citesSchema,
    }),
  ),
});

const dimensionDecimalSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, "Expected a base-10 decimal string")
  .nullable();

export const dimensionOutputSchema = z.object({
  rooms: z.array(
    z.object({
      areaId: z.string().min(1),
      length: dimensionDecimalSchema,
      width: dimensionDecimalSchema,
      height: dimensionDecimalSchema,
      unit: z.string().min(1).max(40),
      lengthOrigin: z.enum(["stated", "estimated"]).nullable(),
      widthOrigin: z.enum(["stated", "estimated"]).nullable(),
      heightOrigin: z.enum(["stated", "estimated"]).nullable(),
      cites: citesSchema,
    }),
  ),
});

export const questionOutputSchema = z.object({
  questions: z.array(
    z.object({
      body: z.string().min(1),
      reason: z.string().min(1),
      critical: z.boolean(),
      cites: citesSchema,
    }),
  ),
});

export const gapOutputSchema = z.object({
  gaps: z.array(
    z.object({
      title: z.string().min(1),
      detail: z.string().default(""),
      areaId: z.string().nullable(),
      cites: citesSchema,
    }),
  ),
});

const decimalRateSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/, "Expected a base-10 decimal string");

export const ratesOutputSchema = z.object({
  finishTier: z.enum(["standard", "high_end"]),
  locality: z.string().max(200).nullable(),
  items: z.array(
    z.object({
      scopeItemId: z.string().min(1),
      unit: z.string().min(1).max(40),
      basis: z.enum(["SF", "LF", "EA"]),
      standardUnitPrice: decimalRateSchema,
      highEndUnitPrice: decimalRateSchema,
    }),
  ),
});

export const verifierOutputSchema = z.object({
  violations: z.array(
    z.object({
      code: z.enum([
        "UNKNOWN_EVIDENCE",
        "QUANTITY_WITHOUT_SOURCE",
        "ALREADY_ANSWERED",
        "DUPLICATE",
        "STRUCTURAL_OR_CODE",
      ]),
      message: z.string().min(1),
      itemTitle: z.string().nullable(),
    }),
  ),
});

export type ObservationOutput = z.infer<typeof observationOutputSchema>;
export type RoomOutput = z.infer<typeof roomOutputSchema>;
export type ScopeOutput = z.infer<typeof scopeOutputSchema>;
export type DimensionOutput = z.infer<typeof dimensionOutputSchema>;
export type QuestionOutput = z.infer<typeof questionOutputSchema>;
export type GapOutput = z.infer<typeof gapOutputSchema>;
export type VerifierOutput = z.infer<typeof verifierOutputSchema>;
export type RatesOutput = z.infer<typeof ratesOutputSchema>;
