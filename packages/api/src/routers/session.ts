import { sessionCurrentSchema } from "@scopesnap/validators";
import { protectedProcedure, router } from "../trpc";

export const sessionRouter = router({
  current: protectedProcedure.query(({ ctx }) => {
    return sessionCurrentSchema.parse({
      clerkUserId: ctx.clerkUserId,
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      role: ctx.membership?.role ?? null,
    });
  }),
});
