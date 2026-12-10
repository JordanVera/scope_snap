import { describe, expect, it } from "vitest";
import { membershipSnapshot } from "./membership-snapshot";

const session = {
  sessionUserId: "user_live",
  sessionOrganizationId: "org_live",
  membershipUserId: "user_live",
  membershipOrganizationId: "org_live",
  role: "org:admin",
  identifier: "ada@example.com",
  firstName: "Ada",
  lastName: "North",
  organizationName: "My Organization",
  organizationSlug: "my-organization",
};

describe("membershipSnapshot", () => {
  it("keeps the active member's email, name, and company", () => {
    expect(membershipSnapshot(session)).toEqual({
      clerkUserId: "user_live",
      clerkOrganizationId: "org_live",
      clerkRole: "org:admin",
      email: "ada@example.com",
      displayName: "Ada North",
      organizationName: "My Organization",
      organizationSlug: "my-organization",
    });
  });

  it("refuses a membership that belongs to someone else", () => {
    expect(membershipSnapshot({ ...session, membershipUserId: "user_other" })).toBeNull();
  });

  it("refuses a membership in a different organization", () => {
    expect(membershipSnapshot({ ...session, membershipOrganizationId: "org_other" })).toBeNull();
  });

  it("stores a placeholder when Clerk did not return an email", () => {
    const snapshot = membershipSnapshot({ ...session, identifier: "ada", firstName: null, lastName: "  " });
    expect(snapshot?.email).toBe("user_live@members.scopesnap.invalid");
    expect(snapshot?.displayName).toBeNull();
  });

  it("uses the organization id when the slug is blank", () => {
    const snapshot = membershipSnapshot({
      ...session,
      organizationName: "  ",
      organizationSlug: " ",
    });
    expect(snapshot?.organizationSlug).toBe("org_live");
    expect(snapshot?.organizationName).toBe("org_live");
  });
});
