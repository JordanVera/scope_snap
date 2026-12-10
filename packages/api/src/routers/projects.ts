import {
  assignmentAddSchema,
  assignmentRemoveSchema,
  idInputSchema,
  projectCreateSchema,
  projectUpdateSchema,
} from "@scopesnap/validators";
import { requirePermission, router, tenantProcedure } from "../trpc";
import {
  addAssignment,
  archiveProject,
  createProject,
  getProject,
  listProjects,
  removeAssignment,
  updateProject,
} from "../services/projects";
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

export const projectsRouter = router({
  list: tenantProcedure.query(({ ctx }) => listProjects(actorOf(ctx))),
  get: tenantProcedure.input(idInputSchema).query(({ ctx, input }) => getProject(actorOf(ctx), input.id)),
  create: projectWriter.input(projectCreateSchema).mutation(({ ctx, input }) => createProject(actorOf(ctx), input)),
  update: projectWriter.input(projectUpdateSchema).mutation(({ ctx, input }) => updateProject(actorOf(ctx), input)),
  archive: projectWriter.input(idInputSchema).mutation(({ ctx, input }) => archiveProject(actorOf(ctx), input.id)),
});

export const assignmentsRouter = router({
  add: projectWriter.input(assignmentAddSchema).mutation(({ ctx, input }) => addAssignment(actorOf(ctx), input)),
  remove: projectWriter
    .input(assignmentRemoveSchema)
    .mutation(({ ctx, input }) => removeAssignment(actorOf(ctx), input.assignmentId)),
});
