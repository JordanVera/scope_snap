export type MembershipSnapshot = {
  clerkUserId: string;
  clerkOrganizationId: string;
  clerkRole: string;
  email: string;
  displayName: string | null;
  organizationName: string;
  organizationSlug: string;
};

/**
 * Turns a Clerk membership into the row this app stores.
 * Returns null when the membership is not the signed-in user in the active organization.
 */
export function membershipSnapshot(input: {
  sessionUserId: string;
  sessionOrganizationId: string;
  membershipUserId: string | null;
  membershipOrganizationId: string | null;
  role: string;
  identifier: string | null;
  firstName: string | null;
  lastName: string | null;
  organizationName: string;
  organizationSlug: string | null;
}): MembershipSnapshot | null {
  if (
    input.membershipUserId !== input.sessionUserId ||
    input.membershipOrganizationId !== input.sessionOrganizationId
  ) {
    return null;
  }

  const identifier = input.identifier?.trim() ?? "";
  const email = identifier.includes("@")
    ? identifier
    : `${input.sessionUserId}@members.scopesnap.invalid`;
  const displayName = [input.firstName, input.lastName].filter(Boolean).join(" ").trim();
  const organizationSlug = input.organizationSlug?.trim() || input.sessionOrganizationId;
  const organizationName = input.organizationName.trim() || organizationSlug;

  return {
    clerkUserId: input.sessionUserId,
    clerkOrganizationId: input.sessionOrganizationId,
    clerkRole: input.role,
    email,
    displayName: displayName.length > 0 ? displayName : null,
    organizationName,
    organizationSlug,
  };
}
