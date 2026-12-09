import { describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import { roleHasPermission } from "@scopesnap/auth";
import { appRouter } from "./root";
import type { Context } from "./context";

const anonymous: Context = {
  clerkUserId: null,
  userId: null,
  organizationId: null,
  membership: null,
};

describe("session.current", () => {
  it("rejects a signed-out caller", async () => {
    const caller = appRouter.createCaller(anonymous);
    await expect(caller.session.current()).rejects.toBeInstanceOf(TRPCError);
    await expect(caller.session.current()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("returns a stored field-technician membership without financial access", async () => {
    const caller = appRouter.createCaller({
      clerkUserId: "user_fixture",
      userId: "00000000-0000-7000-8000-000000000001",
      organizationId: "00000000-0000-7000-8000-000000000002",
      membership: {
        organizationId: "00000000-0000-7000-8000-000000000002",
        role: "FIELD_TECHNICIAN",
      },
    });

    const session = await caller.session.current();
    expect(session.role).toBe("FIELD_TECHNICIAN");
    expect(roleHasPermission(session.role ?? "VIEWER", "estimate:view_financials")).toBe(
      false,
    );
  });
});
