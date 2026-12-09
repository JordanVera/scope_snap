export const permissions = [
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
] as const;

export type Permission = (typeof permissions)[number];
