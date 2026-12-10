import { afterAll, describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { appRouter } from "./root";
import type { Context } from "./context";

const db = getDb();
const createdOrganizationIds: string[] = [];
const createdUserIds: string[] = [];

async function createCompany(name: string, role: "OWNER" | "FIELD_TECHNICIAN" | "ESTIMATOR") {
  const organizationId = createId();
  const userId = createId();
  const membershipId = createId();
  createdOrganizationIds.push(organizationId);
  createdUserIds.push(userId);

  await db.organization.create({
    data: {
      id: organizationId,
      clerkOrganizationId: `test_${organizationId}`,
      name,
      slug: `test-${organizationId}`,
      settings: { create: { id: createId(), currencyCode: "USD" } },
    },
  });
  await db.user.create({
    data: {
      id: userId,
      clerkUserId: `test_${userId}`,
      email: `${userId}@example.test`,
      displayName: name,
    },
  });
  await db.organizationMembership.create({
    data: { id: membershipId, organizationId, userId, role },
  });

  const context: Context = {
    clerkUserId: `test_${userId}`,
    userId,
    organizationId,
    membership: { organizationId, role },
  };

  return { organizationId, userId, membershipId, caller: appRouter.createCaller(context) };
}

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("tenant isolation", () => {
  it("hides a project from another organization and rejects a cross-tenant property", async () => {
    const north = await createCompany("North test", "OWNER");
    const south = await createCompany("South test", "OWNER");

    const customer = await north.caller.customers.create({ displayName: "North customer" });
    const property = await north.caller.properties.create({
      customerId: customer.id,
      name: "North property",
      line1: "1 Test Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    const floor = await north.caller.areas.create({ propertyId: property.id, name: "Floor" });
    const room = await north.caller.areas.create({
      propertyId: property.id,
      parentAreaId: floor.id,
      name: "Room",
    });
    const project = await north.caller.projects.create({
      customerId: customer.id,
      propertyId: property.id,
      name: "North project",
    });

    const southList = await south.caller.projects.list();
    expect(southList.some((item) => item.id === project.id)).toBe(false);
    await expect(south.caller.projects.get({ id: project.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      south.caller.properties.create({
        customerId: customer.id,
        name: "Stolen property",
        line1: "1 Test Street",
        city: "Austin",
        region: "TX",
        postalCode: "78701",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      db.property.create({
        data: {
          id: createId(),
          organizationId: south.organizationId,
          customerId: customer.id,
          name: "Constraint property",
          line1: "1 Test Street",
          city: "Austin",
          region: "TX",
          postalCode: "78701",
        },
      }),
    ).rejects.toThrow();

    await expect(
      north.caller.areas.update({ id: floor.id, parentAreaId: room.id }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("lets an estimator create a project and refuses a field technician", async () => {
    const estimator = await createCompany("Estimator test", "ESTIMATOR");
    const technician = await createCompany("Field test", "FIELD_TECHNICIAN");
    technician.caller = appRouter.createCaller({
      clerkUserId: "shared",
      userId: estimator.userId,
      organizationId: estimator.organizationId,
      membership: { organizationId: estimator.organizationId, role: "FIELD_TECHNICIAN" },
    });

    const customer = await estimator.caller.customers.create({ displayName: "Estimate customer" });
    const property = await estimator.caller.properties.create({
      customerId: customer.id,
      name: "Estimate property",
      line1: "2 Test Street",
      city: "Austin",
      region: "TX",
      postalCode: "78702",
    });
    const project = await estimator.caller.projects.create({
      customerId: customer.id,
      propertyId: property.id,
      name: "Estimate project",
    });
    const visible = await technician.caller.projects.get({ id: project.id });
    expect(visible.name).toBe("Estimate project");
    await expect(
      technician.caller.projects.create({
        customerId: customer.id,
        propertyId: property.id,
        name: "Should fail",
      }),
    ).rejects.toBeInstanceOf(TRPCError);
    await expect(
      technician.caller.projects.create({
        customerId: customer.id,
        propertyId: property.id,
        name: "Should fail",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
