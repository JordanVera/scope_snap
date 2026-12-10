import { roleHasPermission } from "@scopesnap/auth";
import type { Permission } from "@scopesnap/domain";
import { initTRPC, TRPCError } from "@trpc/server";
import type { Context, SessionMembership } from "./context";

const t = initTRPC.context<Context>().create();

export const router = t.router;
export const publicProcedure = t.procedure;

/** Stable copy for a signed-in user whose webhook row is not in Postgres yet. */
export const membershipNotMirroredMessage = "Membership has not been mirrored yet.";

export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.clerkUserId) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }

  return next({
    ctx: {
      ...ctx,
      clerkUserId: ctx.clerkUserId,
    },
  });
});

type TenantContext = Context & {
  clerkUserId: string;
  userId: string;
  organizationId: string;
  membership: SessionMembership;
};

export const tenantProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!ctx.userId || !ctx.organizationId || !ctx.membership) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: membershipNotMirroredMessage,
    });
  }

  const tenant: TenantContext = {
    ...ctx,
    clerkUserId: ctx.clerkUserId,
    userId: ctx.userId,
    organizationId: ctx.organizationId,
    membership: ctx.membership,
  };

  return next({ ctx: tenant });
});

export function requirePermission(permission: Permission) {
  return tenantProcedure.use(({ ctx, next }) => {
    if (!roleHasPermission(ctx.membership.role, permission)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You do not have permission to do that.",
      });
    }

    return next({ ctx });
  });
}
