import "server-only";
import { auth } from "@clerk/nextjs/server";
import type { Context } from "@scopesnap/api";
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

  return {
    clerkUserId: session.userId,
    userId: user?.id ?? null,
    organizationId: organization?.id ?? null,
    membership: membership
      ? { organizationId: membership.organizationId, role: membership.role }
      : null,
  };
}
