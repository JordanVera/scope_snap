import type { OrganizationRole } from "@scopesnap/domain";

export type SessionMembership = {
  organizationId: string;
  role: OrganizationRole;
};

export type Context = {
  clerkUserId: string | null;
  userId: string | null;
  organizationId: string | null;
  membership: SessionMembership | null;
};
