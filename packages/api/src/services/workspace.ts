import { roleHasPermission } from "@scopesnap/auth";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import {
  memberSchema,
  workspaceCurrentSchema,
  type WorkspaceUpdate,
} from "@scopesnap/validators";
import type { Actor } from "./records";
import { notFound, writeAudit } from "./records";

export async function getWorkspace(actor: Actor) {
  const db = getDb();
  const organization = await db.organization.findFirst({
    where: { id: actor.organizationId },
    include: { settings: true, branding: true },
  });
  if (!organization) {
    notFound();
  }

  return workspaceCurrentSchema.parse({
    organizationId: organization.id,
    name: organization.name,
    role: actor.role,
    currencyCode: organization.settings?.currencyCode ?? "USD",
    measurementSystem: organization.settings?.measurementSystem ?? "IMPERIAL",
    serviceCity: organization.settings?.serviceCity ?? null,
    serviceRegion: organization.settings?.serviceRegion ?? null,
    servicePostalCode: organization.settings?.servicePostalCode ?? null,
    branding: organization.branding
      ? {
          legalName: organization.branding.legalName,
          phone: organization.branding.phone,
          email: organization.branding.email,
          website: organization.branding.website,
          proposalNote: organization.branding.proposalNote,
        }
      : null,
    canManageOrganization: roleHasPermission(actor.role, "organization:manage"),
    canCreateProject: roleHasPermission(actor.role, "project:create"),
  });
}

export async function updateWorkspaceSettings(actor: Actor, input: WorkspaceUpdate) {
  const db = getDb();
  const organization = await db.organization.findFirst({
    where: { id: actor.organizationId },
    select: { id: true },
  });
  if (!organization) {
    notFound();
  }

  await db.$transaction(async (tx) => {
    await tx.organizationSettings.upsert({
      where: { organizationId: actor.organizationId },
      create: {
        id: createId(),
        organizationId: actor.organizationId,
        currencyCode: input.currencyCode,
        measurementSystem: input.measurementSystem,
        serviceCity: input.serviceCity ?? null,
        serviceRegion: input.serviceRegion ?? null,
        servicePostalCode: input.servicePostalCode ?? null,
      },
      update: {
        currencyCode: input.currencyCode,
        measurementSystem: input.measurementSystem,
        serviceCity: input.serviceCity ?? null,
        serviceRegion: input.serviceRegion ?? null,
        servicePostalCode: input.servicePostalCode ?? null,
      },
    });
    const branding = await tx.organizationBranding.upsert({
      where: { organizationId: actor.organizationId },
      create: {
        id: createId(),
        organizationId: actor.organizationId,
        legalName: input.legalName,
        phone: input.phone ?? null,
        email: input.email ?? null,
        website: input.website ?? null,
        proposalNote: input.proposalNote ?? null,
      },
      update: {
        legalName: input.legalName,
        phone: input.phone ?? null,
        email: input.email ?? null,
        website: input.website ?? null,
        proposalNote: input.proposalNote ?? null,
      },
    });
    await tx.auditLog.create({
      data: {
        id: createId(),
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "workspace.settings.update",
        resourceType: "OrganizationBranding",
        resourceId: branding.id,
      },
    });
  });

  return getWorkspace(actor);
}

export async function listMembers(actor: Actor) {
  const rows = await getDb().organizationMembership.findMany({
    where: { organizationId: actor.organizationId },
    include: { user: true },
    orderBy: { createdAt: "asc" },
  });

  return rows.map((row) =>
    memberSchema.parse({
      membershipId: row.id,
      userId: row.userId,
      displayName: row.user.displayName,
      email: row.user.email,
      role: row.role,
    }),
  );
}

export async function touchAudit(actor: Actor, action: string, resourceType: string, resourceId: string) {
  await writeAudit({
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    action,
    resourceType,
    resourceId,
  });
}
