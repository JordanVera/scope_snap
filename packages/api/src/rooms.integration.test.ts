import { afterAll, describe, expect, it } from "vitest";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { appRouter } from "./root";
import type { Context } from "./context";
import { acceptProposedRooms } from "./services/rooms";

const db = getDb();
const createdOrganizationIds: string[] = [];
const createdUserIds: string[] = [];

async function createCompany(name: string) {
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
    data: { id: createId(), organizationId, userId, role: "OWNER" },
  });
  const context: Context = {
    clerkUserId: `test_${userId}`,
    userId,
    organizationId,
    membership: { organizationId, role: "OWNER" },
  };
  return { organizationId, userId, caller: appRouter.createCaller(context) };
}

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("room accept and revise", () => {
  it("reuses an existing area, replaces markers on revise, and rejects a change while drafting", async () => {
    const triggerKey = process.env.TRIGGER_SECRET_KEY;
    delete process.env.TRIGGER_SECRET_KEY;
    try {
      const company = await createCompany("Rooms co");
      const customer = await company.caller.customers.create({ displayName: "Rooms customer" });
      const property = await company.caller.properties.create({
        customerId: customer.id,
        name: "Rooms property",
        line1: "2 Test Street",
        city: "Austin",
        region: "TX",
        postalCode: "78701",
      });
      const project = await company.caller.projects.create({
        customerId: customer.id,
        propertyId: property.id,
        name: "Rooms project",
      });
      const kitchenId = createId();
      await db.propertyArea.create({
        data: {
          id: kitchenId,
          organizationId: company.organizationId,
          propertyId: property.id,
          name: "Kitchen",
          sortOrder: 0,
        },
      });
      const walkthroughId = createId();
      const startedAt = new Date("2026-12-21T18:00:00.000Z");
      await db.walkthrough.create({
        data: {
          id: walkthroughId,
          organizationId: company.organizationId,
          projectId: project.id,
          status: "REVIEW",
          startedAt,
          endedAt: new Date("2026-12-21T18:10:00.000Z"),
        },
      });
      const proposalId = createId();
      await db.roomProposal.create({
        data: {
          id: proposalId,
          organizationId: company.organizationId,
          walkthroughId,
          generation: 1,
          sortOrder: 0,
          name: "Kitchen",
          modelName: "Kitchen",
          confidence: 90,
          announcedByVoice: true,
          needsReview: false,
          status: "PROPOSED",
          ranges: [{ startMs: 0, endMs: 10_000 }],
          citedSegmentIds: [],
          citedEvidenceIds: [],
        },
      });

      expect(await acceptProposedRooms({ organizationId: company.organizationId, walkthroughId })).toBe(true);
      const accepted = await db.roomProposal.findFirstOrThrow({ where: { id: proposalId } });
      expect(accepted.status).toBe("CONFIRMED");
      expect(accepted.areaId).toBe(kitchenId);
      expect(await db.propertyArea.count({ where: { propertyId: property.id, name: "Kitchen" } })).toBe(1);
      const firstMarkers = await db.walkthroughAreaChange.findMany({ where: { walkthroughId } });
      expect(firstMarkers).toHaveLength(1);
      expect(firstMarkers[0]?.createdAt.toISOString()).toBe(startedAt.toISOString());

      await company.caller.rooms.confirm({
        walkthroughId,
        rooms: [{ id: proposalId, name: "Kitchen", ranges: [{ startMs: 2_000, endMs: 12_000 }] }],
      });
      const revisedMarkers = await db.walkthroughAreaChange.findMany({ where: { walkthroughId } });
      expect(revisedMarkers).toHaveLength(1);
      expect(revisedMarkers[0]?.createdAt.toISOString()).toBe(new Date(startedAt.getTime() + 2_000).toISOString());

      await db.aiRun.create({
        data: {
          id: createId(),
          organizationId: company.organizationId,
          walkthroughId,
          generation: 2,
          status: "PENDING",
          startStage: "OBSERVE",
        },
      });
      await expect(
        company.caller.rooms.confirm({
          walkthroughId,
          rooms: [{ id: proposalId, name: "Kitchen", ranges: [{ startMs: 2_000, endMs: 12_000 }] }],
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    } finally {
      if (triggerKey === undefined) {
        delete process.env.TRIGGER_SECRET_KEY;
      } else {
        process.env.TRIGGER_SECRET_KEY = triggerKey;
      }
    }
  });
});
