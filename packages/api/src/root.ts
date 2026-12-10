import { areasRouter, propertiesRouter } from "./routers/properties";
import { assignmentsRouter, projectsRouter } from "./routers/projects";
import { customersRouter } from "./routers/customers";
import { sessionRouter } from "./routers/session";
import { workspaceRouter } from "./routers/workspace";
import { publicProcedure, router } from "./trpc";

export const appRouter = router({
  health: publicProcedure.query(() => {
    return { ok: true as const, service: "scopesnap" };
  }),
  session: sessionRouter,
  workspace: workspaceRouter,
  customers: customersRouter,
  properties: propertiesRouter,
  areas: areasRouter,
  projects: projectsRouter,
  assignments: assignmentsRouter,
});

export type AppRouter = typeof appRouter;
