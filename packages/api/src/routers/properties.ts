import {
  areaCreateSchema,
  areaListInputSchema,
  areaUpdateSchema,
  idInputSchema,
  propertyCreateSchema,
  propertyListInputSchema,
  propertyUpdateSchema,
} from "@scopesnap/validators";
import { requirePermission, router, tenantProcedure } from "../trpc";
import {
  archiveArea,
  archiveProperty,
  createArea,
  createProperty,
  getProperty,
  listAreas,
  listProperties,
  updateArea,
  updateProperty,
} from "../services/properties";
import type { Actor } from "../services/records";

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

const projectWriter = requirePermission("project:create");

export const propertiesRouter = router({
  list: tenantProcedure
    .input(propertyListInputSchema.optional())
    .query(({ ctx, input }) => listProperties(actorOf(ctx), input?.customerId)),
  get: tenantProcedure.input(idInputSchema).query(({ ctx, input }) => getProperty(actorOf(ctx), input.id)),
  create: projectWriter
    .input(propertyCreateSchema)
    .mutation(({ ctx, input }) => createProperty(actorOf(ctx), input)),
  update: projectWriter
    .input(propertyUpdateSchema)
    .mutation(({ ctx, input }) => updateProperty(actorOf(ctx), input)),
  archive: projectWriter
    .input(idInputSchema)
    .mutation(({ ctx, input }) => archiveProperty(actorOf(ctx), input.id)),
});

export const areasRouter = router({
  list: tenantProcedure
    .input(areaListInputSchema)
    .query(({ ctx, input }) => listAreas(actorOf(ctx), input.propertyId)),
  create: projectWriter.input(areaCreateSchema).mutation(({ ctx, input }) => createArea(actorOf(ctx), input)),
  update: projectWriter.input(areaUpdateSchema).mutation(({ ctx, input }) => updateArea(actorOf(ctx), input)),
  archive: projectWriter.input(idInputSchema).mutation(({ ctx, input }) => archiveArea(actorOf(ctx), input.id)),
});
