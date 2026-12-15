import { mediaProcessTaskId } from "@scopesnap/storage";
import { task } from "@trigger.dev/sdk";
import { processMediaAsset } from "../process-media";

export const processMedia = task({
  id: mediaProcessTaskId,
  retry: {
    maxAttempts: 3,
  },
  run: async (payload: { organizationId: string; mediaAssetId: string }) => {
    await processMediaAsset(payload);
  },
});
