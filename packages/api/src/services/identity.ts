import { createId, organizationRoleFromClerk, type OrganizationRole } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";

export { membershipSnapshot } from "./membership-snapshot";

export type ClerkUserInput = {
  clerkUserId: string;
  email: string;
  displayName: string | null;
};

export type ClerkOrganizationInput = {
  clerkOrganizationId: string;
  name: string;
  slug: string;
};

export async function upsertUser(input: ClerkUserInput) {
  const db = getDb();
  return db.user.upsert({
    where: { clerkUserId: input.clerkUserId },
    update: { email: input.email, displayName: input.displayName },
    create: {
      id: createId(),
      clerkUserId: input.clerkUserId,
      email: input.email,
      displayName: input.displayName,
    },
  });
}

export async function upsertOrganization(input: ClerkOrganizationInput) {
  const db = getDb();
  return db.organization.upsert({
    where: { clerkOrganizationId: input.clerkOrganizationId },
    update: { name: input.name, slug: input.slug },
    create: {
      id: createId(),
      clerkOrganizationId: input.clerkOrganizationId,
      name: input.name,
      slug: input.slug,
      settings: { create: { id: createId(), currencyCode: "USD" } },
    },
  });
}

export async function upsertMembership(input: {
  clerkUserId: string;
  clerkOrganizationId: string;
  clerkRole: string;
  email: string;
  displayName: string | null;
  organizationName: string;
  organizationSlug: string;
}) {
  const db = getDb();
  const user = await upsertUser({
    clerkUserId: input.clerkUserId,
    email: input.email,
    displayName: input.displayName,
  });
  const organization = await upsertOrganization({
    clerkOrganizationId: input.clerkOrganizationId,
    name: input.organizationName,
    slug: input.organizationSlug,
  });
  const role: OrganizationRole = organizationRoleFromClerk(input.clerkRole);

  const membership = await db.organizationMembership.upsert({
    where: { organizationId_userId: { organizationId: organization.id, userId: user.id } },
    update: { role },
    create: {
      id: createId(),
      organizationId: organization.id,
      userId: user.id,
      role,
    },
  });

  await db.auditLog.create({
    data: {
      id: createId(),
      organizationId: organization.id,
      actorUserId: user.id,
      action: "membership.upsert",
      resourceType: "OrganizationMembership",
      resourceId: membership.id,
      metadata: { clerkRole: input.clerkRole, role },
    },
  });

  return membership;
}

export async function deleteMembership(input: {
  clerkUserId: string;
  clerkOrganizationId: string;
}) {
  const db = getDb();
  const user = await db.user.findUnique({ where: { clerkUserId: input.clerkUserId } });
  const organization = await db.organization.findUnique({
    where: { clerkOrganizationId: input.clerkOrganizationId },
  });
  if (!user || !organization) {
    return;
  }

  await db.organizationMembership.deleteMany({
    where: { organizationId: organization.id, userId: user.id },
  });

  await db.auditLog.create({
    data: {
      id: createId(),
      organizationId: organization.id,
      actorUserId: user.id,
      action: "membership.delete",
      resourceType: "OrganizationMembership",
      metadata: { clerkUserId: input.clerkUserId },
    },
  });
}
