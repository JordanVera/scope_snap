import {
  idInputSchema,
  removeEvidenceResultSchema,
  removeEvidenceSchema,
  submitEvidenceRevisionSchema,
  uploadCreateSchema,
} from "@scopesnap/validators";
import { requirePermission, router, tenantProcedure } from "../trpc";
import { galleryForProject } from "../services/gallery";
import { markUploadsComplete, submitEvidenceRevision } from "../services/scope";
import { createMediaUpload, ensureProcessing, retryProcessing } from "../services/media";
import { removeEvidence } from "../services/remove-evidence";
import type { Actor } from "../services/records";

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

const capture = requirePermission("walkthrough:capture");

export const syncMediaRouter = router({
  createUpload: capture
    .input(uploadCreateSchema)
    .mutation(({ ctx, input }) => createMediaUpload(actorOf(ctx), input)),
  processing: capture
    .input(idInputSchema)
    .query(({ ctx, input }) => ensureProcessing(actorOf(ctx), input.id)),
  retryProcessing: capture
    .input(idInputSchema)
    .mutation(({ ctx, input }) => retryProcessing(actorOf(ctx), input.id)),
});

export const walkthroughsRouter = router({
  removeEvidence: tenantProcedure
    .input(removeEvidenceSchema)
    .output(removeEvidenceResultSchema)
    .mutation(({ ctx, input }) => removeEvidence(actorOf(ctx), input)),
  submitEvidenceRevision: requirePermission("estimate:edit")
    .input(submitEvidenceRevisionSchema)
    .mutation(({ ctx, input }) => submitEvidenceRevision(actorOf(ctx), input)),
  uploadsComplete: capture
    .input(idInputSchema)
    .mutation(({ ctx, input }) => markUploadsComplete(actorOf(ctx), input.id)),
  forProject: tenantProcedure
    .input(idInputSchema)
    .query(({ ctx, input }) => galleryForProject(actorOf(ctx), input.id)),
});
