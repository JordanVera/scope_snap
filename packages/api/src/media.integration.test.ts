import { afterAll, describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { createFakeStorage, setStorageClientForTests } from "@scopesnap/storage";
import { appRouter } from "./root";
import type { Context } from "./context";
import { completeMediaUpload } from "./services/media";

const db = getDb();
const createdOrganizationIds: string[] = [];
const createdUserIds: string[] = [];

async function createCompany(name: string, role: "OWNER" | "VIEWER" | "FIELD_TECHNICIAN" = "OWNER") {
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

  return {
    organizationId,
    userId,
    role,
    caller: appRouter.createCaller(context),
  };
}

afterAll(async () => {
  setStorageClientForTests(null);
  await db.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("walkthrough sync and media", () => {
  it("keeps a walkthrough inside the company and replays an idempotency key", async () => {
    const triggerKey = process.env.TRIGGER_SECRET_KEY;
    delete process.env.TRIGGER_SECRET_KEY;
    setStorageClientForTests(createFakeStorage());
    try {
    const north = await createCompany("North media");
    const south = await createCompany("South media");
    const viewer = appRouter.createCaller({
      clerkUserId: "viewer",
      userId: north.userId,
      organizationId: north.organizationId,
      membership: { organizationId: north.organizationId, role: "VIEWER" },
    });

    const customer = await north.caller.customers.create({ displayName: "North customer" });
    const property = await north.caller.properties.create({
      customerId: customer.id,
      name: "North property",
      line1: "1 Test Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    const project = await north.caller.projects.create({
      customerId: customer.id,
      propertyId: property.id,
      name: "North project",
    });

    const walkthroughId = createId();
    const startedAt = new Date().toISOString();
    const push = {
      operationType: "walkthrough.start" as const,
      idempotencyKey: `walkthrough.start:${walkthroughId}`,
      entityId: walkthroughId,
      projectId: project.id,
      startedAt,
    };

    await expect(viewer.sync.push(push)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const first = await north.caller.sync.push(push);
    const second = await north.caller.sync.push(push);
    expect(second).toEqual(first);
    expect(await db.walkthrough.count({ where: { id: walkthroughId } })).toBe(1);

    await expect(south.caller.walkthroughs.forProject({ id: project.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      south.caller.sync.push({ ...push, idempotencyKey: `walkthrough.start:${createId()}` }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const gallery = await north.caller.walkthroughs.forProject({ id: project.id });
    expect(gallery.walkthroughs.map((walkthrough) => walkthrough.id)).toContain(walkthroughId);
    expect(
      gallery.walkthroughs.find((walkthrough) => walkthrough.id === walkthroughId)
        ?.uploadsCompletedAt,
    ).toBeNull();

    const segmentId = createId();
    await north.caller.sync.push({
      operationType: "segment.video",
      idempotencyKey: `segment.video:${segmentId}`,
      entityId: segmentId,
      walkthroughId,
      durationMs: 1000,
      startedAt,
    });
    const upload = await north.caller.media.createUpload({
      idempotencyKey: `upload:${segmentId}`,
      walkthroughId,
      segmentId,
      captureEntryId: null,
      kind: "video",
      contentType: "video/mp4",
      byteSize: 32,
    });
    expect(upload.status).toBe("open");
    expect(upload.parts).toHaveLength(1);
    expect(upload.parts[0]?.url).toContain("fake-storage.test");

    await expect(
      completeMediaUpload(
        {
          organizationId: south.organizationId,
          userId: south.userId,
          role: "OWNER",
        },
        upload.uploadId,
        { parts: [{ partNumber: 1, etag: "\"part\"" }] },
      ),
    ).rejects.toBeInstanceOf(TRPCError);

    const completed = await completeMediaUpload(
      {
        organizationId: north.organizationId,
        userId: north.userId,
        role: "OWNER",
      },
      upload.uploadId,
      { parts: [{ partNumber: 1, etag: "\"part\"" }] },
    );
    const replayed = await completeMediaUpload(
      {
        organizationId: north.organizationId,
        userId: north.userId,
        role: "OWNER",
      },
      upload.uploadId,
      { parts: [{ partNumber: 1, etag: "\"part\"" }] },
    );
    expect(replayed.assetId).toBe(completed.assetId);
    expect(completed.processing).toBe("not_configured");
    const jobs = await db.processingJob.findMany({ where: { mediaAssetId: completed.assetId } });
    expect(jobs.map((job) => job.stage).sort()).toEqual(["AUDIO", "FRAMES", "PROBE", "THUMBNAIL"]);

    const hidden = await db.mediaAsset.findFirst({
      where: { id: completed.assetId, organizationId: south.organizationId },
    });
    expect(hidden).toBeNull();
    } finally {
      if (triggerKey === undefined) {
        delete process.env.TRIGGER_SECRET_KEY;
      } else {
        process.env.TRIGGER_SECRET_KEY = triggerKey;
      }
    }
  });
});
