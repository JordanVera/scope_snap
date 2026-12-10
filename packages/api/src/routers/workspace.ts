import {
  workspaceUpdateSchema,
} from "@scopesnap/validators";
import { requirePermission, router, tenantProcedure } from "../trpc";
import type { Actor } from "../services/records";
import { getWorkspace, listMembers, updateWorkspaceSettings } from "../services/workspace";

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

export const workspaceRouter = router({
  current: tenantProcedure.query(({ ctx }) => getWorkspace(actorOf(ctx))),
  members: tenantProcedure.query(({ ctx }) => listMembers(actorOf(ctx))),
  updateSettings: requirePermission("organization:manage")
    .input(workspaceUpdateSchema)
    .mutation(({ ctx, input }) => updateWorkspaceSettings(actorOf(ctx), input)),
});
