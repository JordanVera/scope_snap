import { sessionRouter } from "./routers/session";
import { publicProcedure, router } from "./trpc";

export const appRouter = router({
  health: publicProcedure.query(() => {
    return { ok: true as const, service: "scopesnap" };
  }),
  session: sessionRouter,
});

export type AppRouter = typeof appRouter;
