import { syncPushSchema } from "@scopesnap/validators";
import { requirePermission, router } from "../trpc";
import type { Actor } from "../services/records";
import { pushSync } from "../services/sync";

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

export const syncRouter = router({
  push: capture.input(syncPushSchema).mutation(({ ctx, input }) => pushSync(actorOf(ctx), input)),
});
