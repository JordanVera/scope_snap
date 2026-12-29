import { z } from "zod";
import { idSchema } from "./commercial";

const decimalStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, "Expected a base-10 decimal string");

export const pricingMethodSchema = z.enum([
  "fixed",
  "unit",
  "labor_only",
  "material_only",
  "combined",
  "allowance",
  "cost_plus",
  "markup",
  "target_margin",
]);

export const priceBookItemSchema = z.object({
  category: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(200),
  unit: z.string().trim().min(1).max(40),
  unitCost: decimalStringSchema,
  unitPrice: decimalStringSchema,
  method: pricingMethodSchema,
  markupRate: decimalStringSchema.nullable(),
  marginRate: decimalStringSchema.nullable(),
  taxClass: z.string().trim().min(1).max(40),
  minimumCharge: decimalStringSchema.nullable(),
  optional: z.boolean(),
});

export const priceBookCsvSchema = z.object({
  csv: z.string().min(1).max(500_000),
});

export const priceFeedbackSchema = z.object({
  itemId: idSchema,
  phrase: z.string().trim().min(1).max(200),
});

export const taxRuleSchema = z.object({
  taxClass: z.string().trim().min(1).max(40),
  rate: decimalStringSchema,
});

export const estimateProjectSchema = z.object({
  projectId: idSchema,
  versionId: idSchema.optional(),
});

export const finishTierSchema = z.enum(["standard", "high_end"]);
export const rateSourceSchema = z.enum(["price_book", "regional", "manual", "unpriced"]);

export const estimateLineUpdateSchema = z.object({
  id: idSchema,
  productName: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().min(1).max(400),
  quantity: decimalStringSchema,
  unit: z.string().trim().min(1).max(40),
  selected: z.boolean(),
  optional: z.boolean(),
  priceBookItemId: idSchema.nullable(),
  unitPrice: decimalStringSchema.nullable().optional(),
  discountKind: z.enum(["percent", "fixed"]).nullable(),
  discountValue: decimalStringSchema.nullable(),
});

export const estimateFinishTierSchema = z.object({
  versionId: idSchema,
  finishTier: finishTierSchema,
});

export const estimateLineCreateSchema = z.object({
  versionId: idSchema,
  sectionId: idSchema,
  description: z.string().trim().min(1).max(400),
  quantity: decimalStringSchema,
  unit: z.string().trim().min(1).max(40),
  priceBookItemId: idSchema.nullable(),
});

export const estimateAdjustmentSchema = z.object({
  versionId: idSchema,
  label: z.string().trim().min(1).max(120),
  kind: z.enum(["percent", "fixed"]),
  value: decimalStringSchema,
});

export const estimateSectionSchema = z.object({
  versionId: idSchema,
  name: z.string().trim().min(1).max(120),
});

export const deriveAreaSchema = z.object({
  scopeItemId: idSchema,
  lengthMeasurementId: idSchema,
  widthMeasurementId: idSchema,
});

export const roomDimensionUpdateSchema = z.object({
  versionId: idSchema,
  sectionId: idSchema,
  length: decimalStringSchema,
  width: decimalStringSchema,
  height: decimalStringSchema,
  unit: z.string().trim().min(1).max(40),
});

const estimateLineViewSchema = z.object({
  id: z.string(),
  sectionId: z.string(),
  productName: z.string(),
  description: z.string(),
  quantity: z.string().nullable(),
  unit: z.string(),
  unitPrice: z.string().nullable(),
  customerAmount: z.string().nullable(),
  taxAmount: z.string().nullable(),
  taxClass: z.string(),
  optional: z.boolean(),
  selected: z.boolean(),
  requiresReview: z.boolean(),
  unapproved: z.boolean().default(false),
  rateSource: rateSourceSchema.default("unpriced"),
  priceBookItemId: z.string().nullable(),
  unitCost: z.string().nullable().optional(),
  markupRate: z.string().nullable().optional(),
  marginRate: z.string().nullable().optional(),
  extendedCost: z.string().nullable().optional(),
});

export const estimateViewSchema = z.object({
  projectId: z.string(),
  canEdit: z.boolean(),
  canViewFinancials: z.boolean(),
  currencyCode: z.string(),
  customerName: z.string(),
  propertyAddress: z.string(),
  companyName: z.string(),
  companyPhone: z.string().nullable(),
  companyEmail: z.string().nullable(),
  companyWebsite: z.string().nullable(),
  needsLocation: z.boolean(),
  versions: z.array(
    z.object({
      id: z.string(),
      number: z.number(),
      status: z.enum(["DRAFT", "SAVED"]),
      subtotal: z.string(),
      tax: z.string(),
      total: z.string(),
    }),
  ),
  version: z
    .object({
      id: z.string(),
      number: z.number(),
      status: z.enum(["DRAFT", "SAVED"]),
      createdAt: z.string(),
      finishTier: finishTierSchema,
      rateLocality: z.string().nullable(),
      subtotal: z.string(),
      tax: z.string(),
      total: z.string(),
      sections: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          areaId: z.string().nullable(),
          dimensionNote: z.string().nullable(),
          dimensionsEstimated: z.boolean(),
          length: z.string().nullable(),
          width: z.string().nullable(),
          height: z.string().nullable(),
          unit: z.string().nullable(),
        }),
      ),
      lines: z.array(estimateLineViewSchema),
      adjustments: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          kind: z.enum(["percent", "fixed"]),
          value: z.string(),
        }),
      ),
    })
    .nullable(),
});

export type EstimateView = z.infer<typeof estimateViewSchema>;
export type PriceBookItemInput = z.infer<typeof priceBookItemSchema>;
