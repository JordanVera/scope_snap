import { aiScopeTaskId, type AiStageName } from "@scopesnap/ai";
import { task } from "@trigger.dev/sdk";
import { processScope } from "../process-scope";

export const processAiScope = task({
  id: aiScopeTaskId,
  queue: { concurrencyLimit: 1 },
  retry: {
    maxAttempts: 3,
  },
  run: async (payload: {
    organizationId: string;
    walkthroughId: string;
    generation: number;
    startStage: AiStageName;
  }) => {
    await processScope(payload);
  },
});
