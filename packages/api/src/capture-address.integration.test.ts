import { afterAll, describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { appRouter } from "./root";
import type { Context } from "./context";

const db = getDb();
const createdOrganizationIds: string[] = [];
const createdUserIds: string[] = [];

async function createCompany(
  name: string,
  role: "OWNER" | "VIEWER" | "FIELD_TECHNICIAN" = "OWNER",
) {
  const organizationId = createId();
  const userId = createId();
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
    data: { id: createId(), organizationId, userId, role },
  });

  const context: Context = {
    clerkUserId: `test_${userId}`,
    userId,
    organizationId,
    membership: { organizationId, role },
  };

  return {
    organizationId,
    caller: appRouter.createCaller(context),
  };
}

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("capture job address", () => {
  it("writes a draft address, keeps a placeholder without one, and accepts a later correction", async () => {
    const owner = await createCompany("Address owner");
    const withAddress = {
      projectId: createId(),
      customerId: createId(),
      propertyId: createId(),
    };
    await owner.caller.sync.push({
      operationType: "project.draft",
      entityId: withAddress.projectId,
      idempotencyKey: withAddress.projectId,
      customerId: withAddress.customerId,
      propertyId: withAddress.propertyId,
      name: "Walkthrough",
      line1: "12 Oak Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    const addressed = await db.project.findUniqueOrThrow({
      where: { id: withAddress.projectId },
      include: { property: true, customer: true },
    });
    expect(addressed.property.line1).toBe("12 Oak Street");
    expect(addressed.property.city).toBe("Austin");
    expect(addressed.customer.displayName).toBe("12 Oak Street, Austin, TX, 78701");
    expect(addressed.name).toBe("12 Oak Street, Austin, TX, 78701");

    const pending = {
      projectId: createId(),
      customerId: createId(),
      propertyId: createId(),
    };
    await owner.caller.sync.push({
      operationType: "project.draft",
      entityId: pending.projectId,
      idempotencyKey: pending.projectId,
      customerId: pending.customerId,
      propertyId: pending.propertyId,
      name: "Walkthrough Dec 28, 10:00 PM",
    });
    const placeholder = await db.property.findUniqueOrThrow({
      where: { id: pending.propertyId },
    });
    expect(placeholder.line1).toBe("Address to be added");

    await owner.caller.sync.push({
      operationType: "property.address",
      entityId: pending.propertyId,
      idempotencyKey: `property.address:${pending.propertyId}:v1`,
      projectId: pending.projectId,
      name: "44 Pine Street, Austin, TX, 78702",
      line1: "44 Pine Street",
      city: "Austin",
      region: "TX",
      postalCode: "78702",
    });
    const updated = await db.project.findUniqueOrThrow({
      where: { id: pending.projectId },
      include: { property: true, customer: true },
    });
    expect(updated.property.line1).toBe("44 Pine Street");
    expect(updated.customer.displayName).toBe("44 Pine Street, Austin, TX, 78702");
  });

  it("lets a field technician start a capture draft and refuses a viewer or another company", async () => {
    const technician = await createCompany("Field capture", "FIELD_TECHNICIAN");
    const viewer = await createCompany("Viewer capture", "VIEWER");
    const north = await createCompany("North capture");
    const south = await createCompany("South capture");
    const draft = {
      projectId: createId(),
      customerId: createId(),
      propertyId: createId(),
    };

    await technician.caller.sync.push({
      operationType: "project.draft",
      entityId: draft.projectId,
      idempotencyKey: draft.projectId,
      customerId: draft.customerId,
      propertyId: draft.propertyId,
      name: "Field walkthrough",
      line1: "9 Market Street",
      city: "Austin",
      region: "TX",
      postalCode: "78703",
    });
    expect(await db.project.findUnique({ where: { id: draft.projectId } })).not.toBeNull();

    await expect(
      viewer.caller.sync.push({
        operationType: "project.draft",
        entityId: createId(),
        idempotencyKey: createId(),
        customerId: createId(),
        propertyId: createId(),
        name: "Viewer walkthrough",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const northDraft = {
      projectId: createId(),
      customerId: createId(),
      propertyId: createId(),
    };
    await north.caller.sync.push({
      operationType: "project.draft",
      entityId: northDraft.projectId,
      idempotencyKey: northDraft.projectId,
      customerId: northDraft.customerId,
      propertyId: northDraft.propertyId,
      name: "North walkthrough",
    });
    await expect(
      south.caller.sync.push({
        operationType: "property.address",
        entityId: northDraft.propertyId,
        idempotencyKey: `south-${northDraft.propertyId}`,
        projectId: northDraft.projectId,
        name: "Stolen",
        line1: "1 Stolen Street",
        city: "Austin",
        region: "TX",
        postalCode: "78701",
      }),
    ).rejects.toBeInstanceOf(TRPCError);
    const stillNorth = await db.property.findUniqueOrThrow({
      where: { id: northDraft.propertyId },
    });
    expect(stillNorth.line1).toBe("Address to be added");
    expect(stillNorth.organizationId).toBe(north.organizationId);
  });
});
