import { describe, expect, it } from "vitest";
import { organizationRoleFromClerk } from "./roles";

describe("organizationRoleFromClerk", () => {
  it("maps the company creator admin role without granting owner", () => {
    expect(organizationRoleFromClerk("org:admin")).toBe("ADMINISTRATOR");
  });

  it("maps the field role and refuses unknown keys", () => {
    expect(organizationRoleFromClerk("org:field_technician")).toBe("FIELD_TECHNICIAN");
    expect(organizationRoleFromClerk("org:something_new")).toBe("VIEWER");
  });
});
