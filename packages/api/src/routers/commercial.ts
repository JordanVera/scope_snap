import { roleHasPermission } from "@scopesnap/auth";
import {
  estimateAdjustmentSchema,
  estimateFinishTierSchema,
  estimateLineCreateSchema,
  estimateLineUpdateSchema,
  estimateProjectSchema,
  estimateSectionSchema,
  roomDimensionUpdateSchema,
  idInputSchema,
  priceBookCsvSchema,
  priceBookItemSchema,
  priceFeedbackSchema,
  taxRuleSchema,
} from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import {
  addEstimateAdjustment,
  addEstimateLine,
  addEstimateSection,
  buildEstimateDraft,
  getEstimate,
  refreshEstimatePrices,
  removeEstimateAdjustment,
  removeEstimateLine,
  saveEstimateVersion,
  setEstimateFinishTier,
  updateEstimateLine,
} from "../services/estimate";
import { updateRoomDimensions } from "../services/room-dimensions";
import {
  archivePriceBookItem,
  commitPriceBookCsv,
  getPriceBook,
  previewPriceBookCsv,
  recordPriceFeedback,
  savePriceBookItem,
  saveTaxRule,
} from "../services/price-book";
import type { Actor } from "../services/records";
import { requirePermission, router, tenantProcedure } from "../trpc";

function actorOf(ctx: {
  organizationId: string;
  userId: string;
  membership: { role: Actor["role"] };
}): Actor {
  return {
    organizationId: ctx.organizationId,
    userId: ctx.userId,
    role: ctx.membership.role,
  };
}

const estimateRead = tenantProcedure.use(({ ctx, next }) => {
  if (!roleHasPermission(ctx.membership.role, "estimate:edit")) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to do that." });
  }
  return next({ ctx });
});

const priceRead = tenantProcedure.use(({ ctx, next }) => {
  if (
    !roleHasPermission(ctx.membership.role, "price_book:manage") &&
    !roleHasPermission(ctx.membership.role, "estimate:edit")
  ) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to do that." });
  }
  return next({ ctx });
});

export const priceBookRouter = router({
  current: priceRead.query(({ ctx }) => getPriceBook(actorOf(ctx))),
  saveItem: requirePermission("price_book:manage")
    .input(priceBookItemSchema)
    .mutation(({ ctx, input }) => savePriceBookItem(actorOf(ctx), input)),
  archiveItem: requirePermission("price_book:manage")
    .input(idInputSchema)
    .mutation(({ ctx, input }) => archivePriceBookItem(actorOf(ctx), input.id)),
  csvPreview: requirePermission("price_book:manage")
    .input(priceBookCsvSchema)
    .mutation(({ ctx, input }) => previewPriceBookCsv(actorOf(ctx), input.csv)),
  csvCommit: requirePermission("price_book:manage")
    .input(priceBookCsvSchema)
    .mutation(({ ctx, input }) => commitPriceBookCsv(actorOf(ctx), input.csv)),
  feedback: requirePermission("estimate:edit")
    .input(priceFeedbackSchema)
    .mutation(({ ctx, input }) => recordPriceFeedback(actorOf(ctx), input.itemId, input.phrase)),
  saveTaxRule: requirePermission("price_book:manage")
    .input(taxRuleSchema)
    .mutation(({ ctx, input }) => saveTaxRule(actorOf(ctx), input.taxClass, input.rate)),
});

export const estimatesRouter = router({
  forProject: estimateRead.input(estimateProjectSchema).query(({ ctx, input }) =>
    getEstimate(actorOf(ctx), input.projectId, input.versionId),
  ),
  build: estimateRead.input(estimateProjectSchema).mutation(async ({ ctx, input }) => {
    await buildEstimateDraft({
      organizationId: ctx.organizationId,
      projectId: input.projectId,
      actorUserId: ctx.userId,
    });
    return getEstimate(actorOf(ctx), input.projectId);
  }),
  saveVersion: estimateRead.input(idInputSchema).mutation(({ ctx, input }) =>
    saveEstimateVersion(actorOf(ctx), input.id),
  ),
  refresh: estimateRead.input(idInputSchema).mutation(({ ctx, input }) =>
    refreshEstimatePrices(actorOf(ctx), input.id),
  ),
  updateLine: estimateRead.input(estimateLineUpdateSchema).mutation(({ ctx, input }) =>
    updateEstimateLine(actorOf(ctx), input),
  ),
  addLine: estimateRead.input(estimateLineCreateSchema).mutation(({ ctx, input }) =>
    addEstimateLine(actorOf(ctx), input),
  ),
  removeLine: estimateRead.input(idInputSchema).mutation(({ ctx, input }) =>
    removeEstimateLine(actorOf(ctx), input.id),
  ),
  setFinishTier: estimateRead.input(estimateFinishTierSchema).mutation(({ ctx, input }) =>
    setEstimateFinishTier(actorOf(ctx), input.versionId, input.finishTier),
  ),
  updateRoomDimensions: estimateRead.input(roomDimensionUpdateSchema).mutation(({ ctx, input }) =>
    updateRoomDimensions(actorOf(ctx), input),
  ),
  addSection: estimateRead.input(estimateSectionSchema).mutation(({ ctx, input }) =>
    addEstimateSection(actorOf(ctx), input.versionId, input.name),
  ),
  addAdjustment: estimateRead.input(estimateAdjustmentSchema).mutation(({ ctx, input }) =>
    addEstimateAdjustment(actorOf(ctx), input),
  ),
  removeAdjustment: estimateRead.input(idInputSchema).mutation(({ ctx, input }) =>
    removeEstimateAdjustment(actorOf(ctx), input.id),
  ),
});
