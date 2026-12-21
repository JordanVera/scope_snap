import { describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import { createId } from "@scopesnap/domain";
import { membershipNotMirroredMessage } from "./trpc";
import { appRouter } from "./root";
import type { Context } from "./context";

const anonymous: Context = {
  clerkUserId: null,
  userId: null,
  organizationId: null,
  membership: null,
};

const signedInWithoutMembership: Context = {
  clerkUserId: "user_fixture",
  userId: null,
  organizationId: null,
  membership: null,
};

function member(role: Context["membership"] extends infer M ? M extends { role: infer R } ? R : never : never): Context {
  return {
    clerkUserId: "user_fixture",
    userId: "00000000-0000-7000-8000-000000000001",
    organizationId: "00000000-0000-7000-8000-000000000002",
    membership: {
      organizationId: "00000000-0000-7000-8000-000000000002",
      role,
    },
  };
}

const projectInput = {
  customerId: createId(),
  propertyId: createId(),
  name: "Fixture project",
};

describe("company procedure access", () => {
  it("rejects a signed-out caller", async () => {
    const caller = appRouter.createCaller(anonymous);
    await expect(caller.projects.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rejects a signed-in caller whose membership is not mirrored", async () => {
    const caller = appRouter.createCaller(signedInWithoutMembership);
    await expect(caller.projects.list()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: membershipNotMirroredMessage,
    });
  });

  it("rejects project creation for a viewer and a field technician", async () => {
    for (const role of ["VIEWER", "FIELD_TECHNICIAN"] as const) {
      const caller = appRouter.createCaller(member(role));
      await expect(caller.projects.create(projectInput)).rejects.toBeInstanceOf(TRPCError);
      await expect(caller.projects.create(projectInput)).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("rejects a viewer and a field technician from scope approval, the price book, and estimates", async () => {
    for (const role of ["VIEWER", "FIELD_TECHNICIAN"] as const) {
      const caller = appRouter.createCaller(member(role));
      await expect(caller.scope.approveItem({ id: createId() })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller.priceBook.current()).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller.estimates.forProject({ projectId: createId() })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller.priceBook.csvCommit({ csv: "category,name,unit,unitCost,unitPrice,method,rate,taxClass,synonyms" })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
  });

  it("lets an estimator past the permission check", async () => {
    const caller = appRouter.createCaller(member("ESTIMATOR"));
    await expect(caller.projects.create(projectInput)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
