import { estimatesRouter, priceBookRouter } from "./routers/commercial";
import { areasRouter, propertiesRouter } from "./routers/properties";
import { assignmentsRouter, projectsRouter } from "./routers/projects";
import { customersRouter } from "./routers/customers";
import { syncMediaRouter, walkthroughsRouter } from "./routers/media";
import { aiSettingsRouter, roomsRouter, scopeRouter } from "./routers/scope";
import { sessionRouter } from "./routers/session";
import { syncRouter } from "./routers/sync";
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
  sync: syncRouter,
  media: syncMediaRouter,
  walkthroughs: walkthroughsRouter,
  scope: scopeRouter,
  rooms: roomsRouter,
  aiSettings: aiSettingsRouter,
  priceBook: priceBookRouter,
  estimates: estimatesRouter,
});

export type AppRouter = typeof appRouter;
