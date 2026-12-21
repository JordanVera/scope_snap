import {
  aiSettingsUpdateSchema,
  answerQuestionSchema,
  deriveAreaSchema,
  idInputSchema,
  roomsConfirmSchema,
  roomsReviewInputSchema,
  scopeItemEditSchema,
  scopePrepareSchema,
  scopeReviewInputSchema,
  transcriptCorrectionSchema,
} from "@scopesnap/validators";
import {
  answerQuestion,
  correctTranscript,
  deriveScopeArea,
  dismissQuestion,
  editScopeItem,
  getScopeReview,
  prepareScope,
  retryScope,
  setGapState,
  setObservationState,
  setScopeItemState,
} from "../services/scope";
import { getAiSettings, updateAiSettings } from "../services/ai-settings";
import { confirmRooms, getRoomsReview } from "../services/rooms";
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

export const scopeRouter = router({
  review: tenantProcedure.input(scopeReviewInputSchema).query(({ ctx, input }) =>
    getScopeReview(actorOf(ctx), input.walkthroughId),
  ),
  prepare: requirePermission("estimate:edit")
    .input(scopePrepareSchema)
    .mutation(({ ctx, input }) => prepareScope(actorOf(ctx), input.walkthroughId, input.startStage)),
  retry: requirePermission("walkthrough:capture")
    .input(scopeReviewInputSchema)
    .mutation(({ ctx, input }) => retryScope(actorOf(ctx), input.walkthroughId)),
  approveItem: requirePermission("estimate:edit")
    .input(idInputSchema)
    .mutation(({ ctx, input }) => setScopeItemState(actorOf(ctx), input.id, "APPROVED")),
  rejectItem: requirePermission("estimate:edit")
    .input(idInputSchema)
    .mutation(({ ctx, input }) => setScopeItemState(actorOf(ctx), input.id, "REJECTED")),
  editItem: requirePermission("estimate:edit")
    .input(scopeItemEditSchema)
    .mutation(({ ctx, input }) => editScopeItem(actorOf(ctx), input)),
  approveObservation: requirePermission("estimate:edit")
    .input(idInputSchema)
    .mutation(({ ctx, input }) => setObservationState(actorOf(ctx), input.id, "APPROVED")),
  rejectObservation: requirePermission("estimate:edit")
    .input(idInputSchema)
    .mutation(({ ctx, input }) => setObservationState(actorOf(ctx), input.id, "REJECTED")),
  answerQuestion: requirePermission("estimate:edit")
    .input(answerQuestionSchema)
    .mutation(({ ctx, input }) => answerQuestion(actorOf(ctx), input.questionId, input.body)),
  dismissQuestion: requirePermission("estimate:edit")
    .input(idInputSchema)
    .mutation(({ ctx, input }) => dismissQuestion(actorOf(ctx), input.id)),
  approveGap: requirePermission("estimate:edit")
    .input(idInputSchema)
    .mutation(({ ctx, input }) => setGapState(actorOf(ctx), input.id, "APPROVED")),
  rejectGap: requirePermission("estimate:edit")
    .input(idInputSchema)
    .mutation(({ ctx, input }) => setGapState(actorOf(ctx), input.id, "REJECTED")),
  correctTranscript: requirePermission("estimate:edit")
    .input(transcriptCorrectionSchema)
    .mutation(({ ctx, input }) => correctTranscript(actorOf(ctx), input.segmentId, input.text)),
  deriveArea: requirePermission("estimate:edit")
    .input(deriveAreaSchema)
    .mutation(({ ctx, input }) =>
      deriveScopeArea(actorOf(ctx), input.scopeItemId, input.lengthMeasurementId, input.widthMeasurementId),
    ),
});

export const roomsRouter = router({
  review: tenantProcedure
    .input(roomsReviewInputSchema)
    .query(({ ctx, input }) => getRoomsReview(actorOf(ctx), input.walkthroughId)),
  confirm: requirePermission("walkthrough:capture")
    .input(roomsConfirmSchema)
    .mutation(({ ctx, input }) => confirmRooms(actorOf(ctx), input)),
});

export const aiSettingsRouter = router({
  current: tenantProcedure.query(({ ctx }) => getAiSettings(actorOf(ctx))),
  update: requirePermission("organization:manage")
    .input(aiSettingsUpdateSchema)
    .mutation(({ ctx, input }) => updateAiSettings(actorOf(ctx), input)),
});
