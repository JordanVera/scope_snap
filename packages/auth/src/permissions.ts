import type { OrganizationRole, Permission } from "@scopesnap/domain";

const granted: Record<OrganizationRole, readonly Permission[]> = {
  OWNER: [
    "organization:manage",
    "billing:manage",
    "member:manage",
    "project:create",
    "walkthrough:capture",
    "estimate:edit",
    "estimate:view_financials",
    "estimate:publish",
    "integration:manage",
    "price_book:manage",
  ],
  ADMINISTRATOR: [
    "organization:manage",
    "member:manage",
    "project:create",
    "walkthrough:capture",
    "estimate:edit",
    "estimate:view_financials",
    "estimate:publish",
    "integration:manage",
    "price_book:manage",
  ],
  ESTIMATOR: [
    "project:create",
    "walkthrough:capture",
    "estimate:edit",
    "estimate:view_financials",
    "estimate:publish",
  ],
  FIELD_TECHNICIAN: ["walkthrough:capture"],
  VIEWER: [],
};

export function roleHasPermission(role: OrganizationRole, permission: Permission): boolean {
  return granted[role].includes(permission);
}
