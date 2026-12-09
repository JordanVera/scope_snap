export const organizationRoles = [
  "OWNER",
  "ADMINISTRATOR",
  "ESTIMATOR",
  "FIELD_TECHNICIAN",
  "VIEWER",
] as const;

export type OrganizationRole = (typeof organizationRoles)[number];

const clerkRoleMap: Record<string, OrganizationRole> = {
  "org:owner": "OWNER",
  "org:admin": "ADMINISTRATOR",
  "org:estimator": "ESTIMATOR",
  "org:field_technician": "FIELD_TECHNICIAN",
  "org:member": "ESTIMATOR",
  "org:viewer": "VIEWER",
};

/**
 * Maps a Clerk organization role key onto a ScopeSnap role.
 * Unknown keys become VIEWER so a new Clerk role cannot grant access by accident.
 * `org:admin` is Administrator, not Owner. Add `org:owner` in the Clerk dashboard
 * for the billing role.
 */
export function organizationRoleFromClerk(role: string): OrganizationRole {
  return clerkRoleMap[role] ?? "VIEWER";
}
