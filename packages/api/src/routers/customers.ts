import {
  contactCreateSchema,
  contactUpdateSchema,
  customerCreateSchema,
  customerUpdateSchema,
  idInputSchema,
} from "@scopesnap/validators";
import { requirePermission, router, tenantProcedure } from "../trpc";
import {
  archiveCustomer,
  createContact,
  createCustomer,
  getCustomer,
  listCustomers,
  updateContact,
  updateCustomer,
} from "../services/customers";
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

export const customersRouter = router({
  list: tenantProcedure.query(({ ctx }) => listCustomers(actorOf(ctx))),
  get: tenantProcedure.input(idInputSchema).query(({ ctx, input }) => getCustomer(actorOf(ctx), input.id)),
  create: projectWriter.input(customerCreateSchema).mutation(({ ctx, input }) => createCustomer(actorOf(ctx), input)),
  update: projectWriter.input(customerUpdateSchema).mutation(({ ctx, input }) => updateCustomer(actorOf(ctx), input)),
  archive: projectWriter.input(idInputSchema).mutation(({ ctx, input }) => archiveCustomer(actorOf(ctx), input.id)),
  contacts: router({
    create: projectWriter.input(contactCreateSchema).mutation(({ ctx, input }) => createContact(actorOf(ctx), input)),
    update: projectWriter.input(contactUpdateSchema).mutation(({ ctx, input }) => updateContact(actorOf(ctx), input)),
  }),
});
