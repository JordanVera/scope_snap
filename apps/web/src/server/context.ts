import "server-only";
import { auth, clerkClient } from "@clerk/nextjs/server";
import type { Context } from "@scopesnap/api";
import { membershipSnapshot, upsertMembership } from "@scopesnap/api/identity";
import { getDb } from "@scopesnap/db";

const empty: Context = {
  clerkUserId: null,
  userId: null,
  organizationId: null,
  membership: null,
};

export async function createContext(): Promise<Context> {
  if (!process.env.CLERK_SECRET_KEY || !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    return empty;
  }

  // Session tokens only: the cookie on the web, and the bearer JWT from the phone.
  // Machine and API-key tokens are not organization memberships.
  const session = await auth({ acceptsToken: "session_token" });
  if (!session.userId) {
    return empty;
  }

  if (!process.env.DATABASE_URL) {
    return { ...empty, clerkUserId: session.userId };
  }

  const db = getDb();
  const user = await db.user.findUnique({ where: { clerkUserId: session.userId } });
  const organization = session.orgId
    ? await db.organization.findUnique({
        where: { clerkOrganizationId: session.orgId },
      })
    : null;
  const membership =
    user && organization
      ? await db.organizationMembership.findUnique({
          where: {
            organizationId_userId: { organizationId: organization.id, userId: user.id },
          },
        })
      : null;

  if (membership) {
    return {
      clerkUserId: session.userId,
      userId: user?.id ?? null,
      organizationId: organization?.id ?? null,
      membership: { organizationId: membership.organizationId, role: membership.role },
    };
  }

  // A webhook may not have arrived yet. The active Clerk session is enough to copy this membership.
  if (session.orgId) {
    const mirrored = await mirrorActiveMembership(session.userId, session.orgId);
    if (mirrored) {
      return {
        clerkUserId: session.userId,
        userId: mirrored.userId,
        organizationId: mirrored.organizationId,
        membership: { organizationId: mirrored.organizationId, role: mirrored.role },
      };
    }
  }

  return {
    clerkUserId: session.userId,
    userId: user?.id ?? null,
    organizationId: organization?.id ?? null,
    membership: null,
  };
}

async function mirrorActiveMembership(clerkUserId: string, clerkOrganizationId: string) {
  try {
    const client = await clerkClient();
    const listed = await client.organizations.getOrganizationMembershipList({
      organizationId: clerkOrganizationId,
      userId: [clerkUserId],
      limit: 10,
    });
    const row = listed.data.find(
      (membership) =>
        membership.publicUserData?.userId === clerkUserId &&
        membership.organization.id === clerkOrganizationId,
    );
    const snapshot = row
      ? membershipSnapshot({
          sessionUserId: clerkUserId,
          sessionOrganizationId: clerkOrganizationId,
          membershipUserId: row.publicUserData?.userId ?? null,
          membershipOrganizationId: row.organization.id,
          role: row.role,
          identifier: row.publicUserData?.identifier ?? null,
          firstName: row.publicUserData?.firstName ?? null,
          lastName: row.publicUserData?.lastName ?? null,
          organizationName: row.organization.name,
          organizationSlug: row.organization.slug,
        })
      : null;
    if (!snapshot) {
      return null;
    }
    return await upsertMembership(snapshot);
  } catch (error) {
    console.error("Membership mirror failed", error instanceof Error ? error.name : "error");
    return null;
  }
}
