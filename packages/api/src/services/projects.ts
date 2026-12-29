import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { assignmentSchema, projectDetailSchema, projectListItemSchema } from "@scopesnap/validators";
import type { Actor } from "./records";
import { isUniqueViolation, iso, mapCustomer, mapProperty, notFound } from "./records";
import { formatPropertyAddress } from "./regional-rates";
import { touchAudit } from "./workspace";

async function loadProject(actor: Actor, id: string) {
  const row = await getDb().project.findFirst({
    where: { id, organizationId: actor.organizationId },
    include: {
      customer: {
        include: {
          contacts: { where: { archivedAt: null }, orderBy: { name: "asc" } },
        },
      },
      property: {
        include: {
          areas: {
            where: { archivedAt: null },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          },
        },
      },
      assignments: {
        include: { membership: { include: { user: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!row) {
    notFound();
  }
  return projectDetailSchema.parse({
    id: row.id,
    name: row.name,
    archivedAt: row.archivedAt ? iso(row.archivedAt) : null,
    updatedAt: iso(row.updatedAt),
    customer: mapCustomer(row.customer),
    property: {
      ...mapProperty(row.property),
      areas: row.property.areas.map((area) => ({
        id: area.id,
        propertyId: area.propertyId,
        parentAreaId: area.parentAreaId,
        name: area.name,
        sortOrder: area.sortOrder,
      })),
    },
    assignments: row.assignments.map((assignment) =>
      assignmentSchema.parse({
        id: assignment.id,
        projectId: assignment.projectId,
        membershipId: assignment.membershipId,
        displayName: assignment.membership.user.displayName,
        email: assignment.membership.user.email,
        role: assignment.membership.role,
      }),
    ),
  });
}

export async function listProjects(actor: Actor) {
  const rows = await getDb().project.findMany({
    where: { organizationId: actor.organizationId, archivedAt: null },
    include: { customer: true, property: true },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map((row) =>
    projectListItemSchema.parse({
      id: row.id,
      name: row.name,
      customerId: row.customerId,
      customerName: row.customer.displayName,
      propertyId: row.propertyId,
      propertyName: row.property.name,
      propertyAddress: formatPropertyAddress(row.property),
      updatedAt: iso(row.updatedAt),
    }),
  );
}

export async function getProject(actor: Actor, id: string) {
  return loadProject(actor, id);
}

export async function createProject(
  actor: Actor,
  input: { customerId: string; propertyId: string; name: string },
) {
  const db = getDb();
  const property = await db.property.findFirst({
    where: {
      id: input.propertyId,
      organizationId: actor.organizationId,
      customerId: input.customerId,
      archivedAt: null,
      customer: { archivedAt: null, organizationId: actor.organizationId },
    },
    select: { id: true },
  });
  if (!property) {
    notFound();
  }
  const row = await db.project.create({
    data: {
      id: createId(),
      organizationId: actor.organizationId,
      customerId: input.customerId,
      propertyId: input.propertyId,
      name: input.name,
    },
  });
  await touchAudit(actor, "project.create", "Project", row.id);
  return loadProject(actor, row.id);
}

export async function updateProject(actor: Actor, input: { id: string; name: string }) {
  const result = await getDb().project.updateMany({
    where: { id: input.id, organizationId: actor.organizationId, archivedAt: null },
    data: { name: input.name },
  });
  if (result.count === 0) {
    notFound();
  }
  await touchAudit(actor, "project.update", "Project", input.id);
  return loadProject(actor, input.id);
}

export async function archiveProject(actor: Actor, id: string) {
  const result = await getDb().project.updateMany({
    where: { id, organizationId: actor.organizationId, archivedAt: null },
    data: { archivedAt: new Date() },
  });
  if (result.count === 0) {
    notFound();
  }
  await touchAudit(actor, "project.archive", "Project", id);
  return loadProject(actor, id);
}

export async function addAssignment(actor: Actor, input: { projectId: string; membershipId: string }) {
  const db = getDb();
  const project = await db.project.findFirst({
    where: { id: input.projectId, organizationId: actor.organizationId, archivedAt: null },
    select: { id: true },
  });
  const membership = await db.organizationMembership.findFirst({
    where: { id: input.membershipId, organizationId: actor.organizationId },
    select: { id: true },
  });
  if (!project || !membership) {
    notFound();
  }

  try {
    const created = await db.projectAssignment.create({
      data: {
        id: createId(),
        organizationId: actor.organizationId,
        projectId: input.projectId,
        membershipId: input.membershipId,
      },
    });
    await touchAudit(actor, "assignment.add", "ProjectAssignment", created.id);
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }
  }

  return loadProject(actor, input.projectId);
}

export async function removeAssignment(actor: Actor, assignmentId: string) {
  const existing = await getDb().projectAssignment.findFirst({
    where: { id: assignmentId, organizationId: actor.organizationId },
  });
  if (!existing) {
    notFound();
  }
  await getDb().projectAssignment.delete({ where: { id: existing.id } });
  await touchAudit(actor, "assignment.remove", "ProjectAssignment", existing.id);
  return loadProject(actor, existing.projectId);
}
