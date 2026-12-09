import { describe, expect, it } from "vitest";
import { roleHasPermission } from "./permissions";

describe("roleHasPermission", () => {
  it("denies internal financials to a field technician", () => {
    expect(roleHasPermission("FIELD_TECHNICIAN", "estimate:view_financials")).toBe(false);
    expect(roleHasPermission("FIELD_TECHNICIAN", "walkthrough:capture")).toBe(true);
  });

  it("allows the owner to see financials and manage billing", () => {
    expect(roleHasPermission("OWNER", "estimate:view_financials")).toBe(true);
    expect(roleHasPermission("OWNER", "billing:manage")).toBe(true);
  });

  it("keeps billing with the owner", () => {
    expect(roleHasPermission("ADMINISTRATOR", "billing:manage")).toBe(false);
    expect(roleHasPermission("ADMINISTRATOR", "estimate:publish")).toBe(true);
  });

  it("gives a viewer no write permissions", () => {
    expect(roleHasPermission("VIEWER", "project:create")).toBe(false);
    expect(roleHasPermission("VIEWER", "estimate:view_financials")).toBe(false);
  });
});
