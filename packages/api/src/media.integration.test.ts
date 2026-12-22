import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { createFakeStorage, setStorageClientForTests } from "@scopesnap/storage";
import { appRouter } from "./root";
import type { Context } from "./context";
import { completeMediaUpload } from "./services/media";
import { persistMediaDerivative, purgeRetiredEvidence, storageSettleMs } from "./services/evidence-storage";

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
  await db.mediaStorageCleanup.deleteMany({ where: { organizationId: { in: createdOrganizationIds } } });
  await db.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

async function createEvidenceVisit() {
  const owner = await createCompany("Evidence deletion test");
  const projectId = createId();
  const walkthroughId = createId();
  const { organizationId, caller } = owner;
  const startedAt = new Date().toISOString();
  await caller.sync.push({
    operationType: "project.draft", entityId: projectId, idempotencyKey: projectId,
    customerId: createId(), propertyId: createId(), name: "Evidence project",
  });
  await caller.sync.push({
    operationType: "walkthrough.start", entityId: walkthroughId, idempotencyKey: walkthroughId,
    projectId, startedAt,
  });
  const remove = (items: { id: string; kind: "video" | "photo" }[]) =>
    caller.walkthroughs.removeEvidence({ walkthroughId, items });
  const capture = async (kind: "video" | "photo") => {
    const id = createId();
    const sync = kind === "video"
      ? { operationType: "segment.video" as const, idempotencyKey: id, entityId: id, walkthroughId, durationMs: 2000, startedAt }
      : { operationType: "entry.photo" as const, idempotencyKey: id, entityId: id, walkthroughId, areaId: null, createdAt: startedAt };
    await caller.sync.push(sync);
    const request = {
      walkthroughId, kind, idempotencyKey: `upload:${id}`, byteSize: 64,
      contentType: kind === "video" ? "video/mp4" as const : "image/jpeg" as const,
      segmentId: kind === "video" ? id : null,
      captureEntryId: kind === "photo" ? id : null,
    };
    const target = await caller.media.createUpload(request);
    const upload = await db.mediaUpload.findUniqueOrThrow({ where: { id: target.uploadId } });
    const complete = () => completeMediaUpload(owner, upload.id, { parts: [{ partNumber: 1, etag: '"part"' }] });
    return { id, kind, sync, request, upload, complete };
  };
  return { owner, organizationId, walkthroughId, projectId, remove, capture };
}

function signal() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((complete) => { resolve = complete; });
  return { promise, resolve };
}

describe("permanent evidence deletion", () => {
  it("retires a mixed submitted batch, denies other tenants and roles, and retries R2 cleanup", async () => {
    vi.stubEnv("TRIGGER_SECRET_KEY", undefined);
    const storage = createFakeStorage();
    setStorageClientForTests(storage);
    const directory = await mkdtemp(path.join(tmpdir(), "scopesnap-evidence-test-"));
    try {
      const { owner, organizationId, walkthroughId, projectId, remove, capture } = await createEvidenceVisit();
      const visit = { organizationId, walkthroughId };
      const foreign = await createCompany("Foreign deletion test");
      const technician = appRouter.createCaller({
        clerkUserId: "test-technician", organizationId, userId: owner.userId,
        membership: { organizationId, role: "FIELD_TECHNICIAN" },
      });

      const draft = await capture("photo");
      await expect(technician.walkthroughs.removeEvidence({
        walkthroughId, items: [{ id: draft.id, kind: "photo" }],
      })).resolves.toEqual({ evidenceRevision: 1 });
      expect(await db.walkthrough.findUniqueOrThrow({ where: { id: walkthroughId } }))
        .toMatchObject({ evidenceRevision: 1, processedEvidenceRevision: 1 });
      await expect(draft.complete()).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(storage.presignUploadPart({
        key: draft.upload.objectKey, uploadId: draft.upload.multipartUploadId, partNumber: 1, expiresInSeconds: 30,
      })).rejects.toThrow("not open");

      const video = await capture("video");
      const photo = await capture("photo");
      const remaining = await capture("photo");
      const [{ assetId }] = await Promise.all([video.complete(), photo.complete(), remaining.complete()]);
      const filePath = path.join(directory, "fixture");
      await writeFile(filePath, "media fixture");
      const thumbnail = await persistMediaDerivative({
        ...visit, segmentId: video.id, parentAssetId: assetId, kind: "THUMBNAIL", contentType: "image/jpeg", filePath,
      });
      const audio = await persistMediaDerivative({
        ...visit, segmentId: video.id, parentAssetId: assetId, kind: "AUDIO", contentType: "audio/mp4", filePath,
      });
      if (!audio || !thumbnail) throw new Error("Missing test derivatives");
      const wav = await persistMediaDerivative({
        ...visit, segmentId: video.id, parentAssetId: audio.id, kind: "AUDIO", contentType: "audio/wav", filePath,
      });
      const frame = await persistMediaDerivative({
        ...visit, segmentId: video.id, parentAssetId: assetId, kind: "FRAME", contentType: "image/jpeg", filePath,
        frame: { offsetMs: 100 },
      });
      if (!wav || !frame) throw new Error("Missing test derivatives");
      await db.walkthrough.update({
        where: { id: walkthroughId }, data: { uploadsCompletedAt: new Date(), status: "REVIEW" },
      });

      const items = [{ id: video.id, kind: "video" as const }, { id: photo.id, kind: "photo" as const }];
      await expect(foreign.caller.walkthroughs.removeEvidence({ walkthroughId, items })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(technician.walkthroughs.removeEvidence({ walkthroughId, items })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(remove([...items, { id: createId(), kind: "photo" }])).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await db.walkthrough.findUniqueOrThrow({ where: { id: walkthroughId } })).toMatchObject({ evidenceRevision: 1 });

      const purge = storage.purgeObject;
      vi.spyOn(storage, "purgeObject").mockImplementation(async (input) => {
        if (input.key === photo.upload.objectKey) throw new Error("Simulated storage outage");
        return purge(input);
      });
      const revisions = await Promise.all([remove(items), remove([...items, items[0]!])]);
      expect(revisions).toEqual([{ evidenceRevision: 2 }, { evidenceRevision: 2 }]);
      expect(await db.auditLog.count({ where: { organizationId, action: "walkthrough.evidence.remove" } })).toBe(2);
      expect(await db.mediaStorageCleanup.count({ where: { ...visit, objectKey: photo.upload.objectKey } })).toBe(1);
      for (const key of [video.upload.objectKey, thumbnail.objectKey, audio.objectKey, wav.objectKey, frame.objectKey]) {
        await expect(storage.presignDownload({ key, expiresInSeconds: 30 })).rejects.toThrow("not in storage");
      }

      const sign = vi.spyOn(storage, "presignDownload");
      const gallery = await owner.caller.walkthroughs.forProject({ id: projectId });
      const rendered = gallery.walkthroughs[0];
      expect(rendered).toMatchObject({ evidenceRevision: 2, processedEvidenceRevision: 1, uploadsCompletedAt: expect.any(String) });
      expect(rendered?.deletedEvidence).toEqual(expect.arrayContaining([...items, { id: draft.id, kind: "photo" }]));
      expect(rendered?.items.map(({ id }) => id)).toEqual([remaining.id]);
      expect(sign.mock.calls.every(([input]) => input.key === remaining.upload.objectKey)).toBe(true);

      await owner.caller.sync.push({ ...video.sync, idempotencyKey: "late-video-create" });
      await expect(owner.caller.media.createUpload({ ...video.request, idempotencyKey: "late-video-upload" })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(video.complete()).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(persistMediaDerivative({
        ...visit, segmentId: video.id, parentAssetId: assetId, kind: "AUDIO", contentType: "audio/mp4", filePath,
      })).resolves.toBeNull();
      expect(await db.mediaAsset.count({ where: { ...visit, segmentId: video.id, deletedAt: null } })).toBe(0);

      vi.mocked(storage.purgeObject).mockRestore();
      await purgeRetiredEvidence(visit, new Date(Date.now() + storageSettleMs + 1_000));
      await expect(storage.presignDownload({ key: photo.upload.objectKey, expiresInSeconds: 30 })).rejects.toThrow("not in storage");
      expect(await db.mediaStorageCleanup.count({ where: visit })).toBe(0);
    } finally {
      setStorageClientForTests(null);
      vi.unstubAllEnvs();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("purges a completing upload and derivative bytes whose DB write never committed", async () => {
    vi.stubEnv("TRIGGER_SECRET_KEY", undefined);
    const storage = createFakeStorage();
    setStorageClientForTests(storage);
    const directory = await mkdtemp(path.join(tmpdir(), "scopesnap-evidence-race-"));
    try {
      const { organizationId, walkthroughId, remove, capture } = await createEvidenceVisit();
      const visit = { organizationId, walkthroughId };
      const photo = await capture("photo");
      const complete = storage.completeMultipartUpload;
      const started = signal();
      const release = signal();
      vi.spyOn(storage, "completeMultipartUpload").mockImplementationOnce(async (input) => {
        started.resolve();
        await release.promise;
        return complete(input);
      });
      const completion = photo.complete();
      await started.promise;
      const deleting = remove([{ id: photo.id, kind: "photo" }]);
      release.resolve();
      const [{ assetId }] = await Promise.all([completion, deleting]);
      expect(await db.mediaAsset.findUnique({ where: { id: assetId } })).toMatchObject({ deletedAt: expect.any(Date) });
      await expect(storage.presignDownload({ key: photo.upload.objectKey, expiresInSeconds: 30 })).rejects.toThrow("not in storage");

      const video = await capture("video");
      const saved = await video.complete();
      const filePath = path.join(directory, "thumbnail.jpg");
      await writeFile(filePath, "orphan media fixture");
      const uploadFile = storage.uploadFile;
      const spy = vi.spyOn(storage, "uploadFile").mockImplementationOnce(async (input) => {
        await uploadFile(input);
        throw new Error("Simulated lost write acknowledgement");
      });
      await expect(persistMediaDerivative({
        ...visit, segmentId: video.id, parentAssetId: saved.assetId, kind: "THUMBNAIL", contentType: "image/jpeg", filePath,
      })).rejects.toThrow("lost write");
      const key = spy.mock.calls[0]![0].key;
      expect(await db.mediaAsset.findUnique({ where: { objectKey: key } })).toBeNull();
      expect(await db.mediaStorageCleanup.findUnique({ where: { objectKey: key } })).toMatchObject({ sourceAssetId: saved.assetId });
      await remove([{ id: video.id, kind: "video" }]);
      await expect(storage.presignDownload({ key, expiresInSeconds: 30 })).rejects.toThrow("not in storage");
    } finally {
      setStorageClientForTests(null);
      vi.unstubAllEnvs();
      await rm(directory, { recursive: true, force: true });
    }
  });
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
