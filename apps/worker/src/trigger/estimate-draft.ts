import { estimateDraftTaskId } from "@scopesnap/api";
import { task } from "@trigger.dev/sdk";
import { draftEstimate } from "../draft-estimate";

export const draftEstimateTask = task({
  id: estimateDraftTaskId,
  retry: {
    maxAttempts: 3,
  },
  run: async (payload: { organizationId: string; projectId: string; actorUserId: string | null }) => {
    await draftEstimate(payload);
  },
});
