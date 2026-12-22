import { afterAll, describe, expect, it, vi } from "vitest";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { appRouter } from "./root";
import type { Context } from "./context";

const db = getDb();
const triggerScope = vi.hoisted(() => vi.fn());
vi.mock("@trigger.dev/sdk", () => ({ tasks: { trigger: triggerScope } }));
const createdOrganizationIds: string[] = [];
const createdUserIds: string[] = [];

async function createCompany(
  name: string,
  role: "OWNER" | "ESTIMATOR" | "VIEWER" = "OWNER",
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
  return { organizationId, userId, caller: appRouter.createCaller(context) };
}

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: createdOrganizationIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("price book and estimate versions", () => {
  it("submits a deletion revision once, hides stale suggestions, and rebuilds only the open draft", async () => {
    const company = await createCompany("Revision estimator", "ESTIMATOR");
    const unrelated = await createCompany("Unrelated company");
    const viewer = appRouter.createCaller({
      clerkUserId: "viewer",
      userId: company.userId,
      organizationId: company.organizationId,
      membership: { organizationId: company.organizationId, role: "VIEWER" },
    });
    const customer = await company.caller.customers.create({
      displayName: "Revision customer",
    });
    const property = await company.caller.properties.create({
      customerId: customer.id,
      name: "Revision property",
      line1: "1 Test Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    const project = await company.caller.projects.create({
      name: "Evidence revision",
      customerId: customer.id,
      propertyId: property.id,
    });
    const ids = {
      walkthroughId: createId(),
      scopeId: createId(),
      sectionId: createId(),
      approvedId: createId(),
      suggestedId: createId(),
      photoId: createId(),
      keptPhotoId: createId(),
      evidenceId: createId(),
      oldRunId: createId(),
    };
    const tenant = { organizationId: company.organizationId };
    const visit = { ...tenant, walkthroughId: ids.walkthroughId };
    await db.walkthrough.create({
      data: {
        ...tenant,
        id: ids.walkthroughId,
        projectId: project.id,
        status: "REVIEW",
        startedAt: new Date(),
        uploadsCompletedAt: new Date(),
      },
    });
    await db.scope.create({ data: { ...visit, id: ids.scopeId } });
    await db.scopeSection.create({
      data: { ...tenant, id: ids.sectionId, scopeId: ids.scopeId, name: "General" },
    });
    await db.scopeItem.createMany({
      data: [
        { id: ids.approvedId, reviewState: "APPROVED" as const, title: "Keep reviewed work" },
        { id: ids.suggestedId, reviewState: "SUGGESTED" as const, title: "Hide old suggestion" },
      ].map((row) => ({
        ...row,
        modelTitle: row.title,
        ...tenant,
        scopeId: ids.scopeId,
        sectionId: ids.sectionId,
        requiresReview: false,
        generation: 1,
      })),
    });
    await db.mediaAsset.createMany({
      data: [ids.photoId, ids.keptPhotoId].map((id) => ({
        ...visit,
        id,
        objectKey: `test/${id}`,
        kind: "PHOTO",
        contentType: "image/jpeg",
        byteSize: 1,
      })),
    });
    await db.evidenceReference.create({
      data: { ...visit, id: ids.evidenceId, mediaAssetId: ids.photoId, kind: "PHOTO" },
    });
    await db.evidenceLink.create({
      data: {
        ...visit,
        id: createId(),
        kind: "EVIDENCE",
        evidenceReferenceId: ids.evidenceId,
        ownerScopeItemId: ids.approvedId,
      },
    });
    await db.aiRun.create({
      data: {
        ...visit,
        id: ids.oldRunId,
        startStage: "TRANSCRIBE",
        generation: 1,
        status: "PENDING",
      },
    });
    const initial = await company.caller.estimates.build({ projectId: project.id });
    const savedId = initial.version!.id;
    await company.caller.estimates.saveVersion({ id: savedId });
    const savedBefore = await company.caller.estimates.forProject({
      projectId: project.id,
      versionId: savedId,
    });

    await db.$transaction([
      db.mediaAsset.update({
        where: { id: ids.photoId },
        data: { deletedAt: new Date() },
      }),
      db.evidenceReference.update({
        where: { id: ids.evidenceId },
        data: { deletedAt: new Date() },
      }),
      db.walkthrough.update({
        where: { id: ids.walkthroughId },
        data: { evidenceRevision: 1 },
      }),
    ]);

    const submitted = { walkthroughId: ids.walkthroughId, expectedRevision: 1 };
    vi.stubEnv("TRIGGER_SECRET_KEY", "revision-test");
    try {
      await expect(
        viewer.walkthroughs.submitEvidenceRevision(submitted),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        unrelated.caller.walkthroughs.submitEvidenceRevision(submitted),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        company.caller.walkthroughs.submitEvidenceRevision({
          ...submitted,
          expectedRevision: 0,
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      const stale = await company.caller.scope.review({
        walkthroughId: ids.walkthroughId,
      });
      expect(stale).toMatchObject({
        evidenceRevision: 1,
        processedEvidenceRevision: 0,
        run: null,
      });
      expect(stale.sections.flatMap((section) => section.items)).toMatchObject([
        { id: ids.approvedId, evidenceRemoved: true, requiresReview: true, cites: [] },
      ]);
      await expect(
        company.caller.scope.approveItem({ id: ids.suggestedId }),
      ).rejects.toMatchObject({ code: "CONFLICT" });

      expect(
        await Promise.all([
          company.caller.walkthroughs.submitEvidenceRevision(submitted),
          company.caller.walkthroughs.submitEvidenceRevision(submitted),
        ]),
      ).toEqual(
        expect.arrayContaining([
          { state: "queued", generation: 2 },
          { state: "running", generation: 2 },
        ]),
      );
      expect(triggerScope).toHaveBeenCalledTimes(1);
      expect(triggerScope).toHaveBeenCalledWith(
        expect.any(String),
        {
          ...visit,
          generation: 2,
          startStage: "transcribe",
        },
        { concurrencyKey: ids.walkthroughId },
      );
      const pending = await company.caller.scope.review({
        walkthroughId: ids.walkthroughId,
      });
      expect(pending.run).toMatchObject({
        generation: 2,
        evidenceRevision: 1,
        status: "pending",
      });
      expect(pending.pipeline.phase).not.toBe("ready_for_review");
      expect(await db.aiRun.findUnique({ where: { id: ids.oldRunId } })).toMatchObject({
        status: "FAILED",
      });

      const rebuilt = await company.caller.estimates.build({ projectId: project.id });
      expect(rebuilt.version?.lines).toMatchObject([
        { description: "Keep reviewed work", requiresReview: true },
      ]);
      expect(
        await company.caller.estimates.forProject({
          projectId: project.id,
          versionId: savedId,
        }),
      ).toEqual(savedBefore);

      await db.$transaction([
        db.mediaAsset.update({
          where: { id: ids.keptPhotoId },
          data: { deletedAt: new Date() },
        }),
        db.walkthrough.update({
          where: { id: ids.walkthroughId },
          data: { evidenceRevision: 2 },
        }),
      ]);
      await expect(
        company.caller.walkthroughs.submitEvidenceRevision({
          ...submitted,
          expectedRevision: 2,
        }),
      ).resolves.toEqual({ state: "empty", generation: null });
      expect(triggerScope).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("versions a CSV price change and leaves a saved estimate alone", async () => {
    const north = await createCompany("North prices");
    const south = await createCompany("South prices");
    const estimator = appRouter.createCaller({
      clerkUserId: "estimator",
      userId: north.userId,
      organizationId: north.organizationId,
      membership: { organizationId: north.organizationId, role: "ESTIMATOR" },
    });

    const customer = await north.caller.customers.create({
      displayName: "North customer",
    });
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

    const header = "category,name,unit,unitCost,unitPrice,method,rate,taxClass,synonyms";
    const bad = await north.caller.priceBook.csvPreview({
      csv: `${header}\nPlumbing,Install toilet,ea,1e2,250,unit,,exempt,commode`,
    });
    expect(bad.errors.length).toBeGreaterThan(0);

    const first = await north.caller.priceBook.csvCommit({
      csv: `${header}\nPlumbing,Install toilet,ea,100,250,unit,,exempt,commode`,
    });
    expect(first.created).toBe(1);
    const second = await north.caller.priceBook.csvCommit({
      csv: `${header}\nPlumbing,Install toilet,ea,100,400,unit,,exempt,commode`,
    });
    expect(second.versioned).toBe(1);
    const book = await north.caller.priceBook.current();
    const item = book.items.find((row) => row.name === "Install toilet");
    expect(item?.unitPrice).toBe("400.00");
    const versions = await db.priceBookItemVersion.count({
      where: { organizationId: north.organizationId, itemId: item?.id },
    });
    expect(versions).toBe(2);

    await expect(
      estimator.priceBook.csvCommit({
        csv: `${header}\nPlumbing,Install toilet,ea,100,400,unit,,exempt,`,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const walkthroughId = createId();
    const scopeId = createId();
    const sectionId = createId();
    const scopeItemId = createId();
    await db.walkthrough.create({
      data: {
        id: walkthroughId,
        organizationId: north.organizationId,
        projectId: project.id,
        status: "REVIEW",
        startedAt: new Date(),
      },
    });
    await db.scope.create({
      data: { id: scopeId, organizationId: north.organizationId, walkthroughId },
    });
    await db.scopeSection.create({
      data: {
        id: sectionId,
        organizationId: north.organizationId,
        scopeId,
        name: "Bath",
      },
    });
    await db.scopeItem.create({
      data: {
        id: scopeItemId,
        organizationId: north.organizationId,
        scopeId,
        sectionId,
        title: "Install toilet",
        modelTitle: "Install toilet",
          reviewState: "APPROVED" as const,
        requiresReview: false,
        quantity: "2",
        unit: "ea",
        quantityOrigin: "STATED",
        generation: 1,
      },
    });

    await expect(south.caller.scope.review({ walkthroughId })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      south.caller.estimates.forProject({ projectId: project.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await north.caller.priceBook.saveItem({
      category: "Plumbing",
      name: "Install toilet",
      unit: "ea",
      unitCost: "100",
      unitPrice: "250",
      method: "unit",
      markupRate: null,
      marginRate: null,
      taxClass: "exempt",
      minimumCharge: null,
      optional: false,
    });

    const built = await north.caller.estimates.build({ projectId: project.id });
    expect(built.version?.status).toBe("DRAFT");
    expect(built.version?.lines[0]?.customerAmount).toBe("500.00");
    expect(built.version?.total).toBe("500.00");
    const draftId = built.version?.id;
    if (!draftId) {
      throw new Error("missing draft");
    }
    await north.caller.estimates.saveVersion({ id: draftId });

    await north.caller.priceBook.saveItem({
      category: "Plumbing",
      name: "Install toilet",
      unit: "ea",
      unitCost: "100",
      unitPrice: "900",
      method: "unit",
      markupRate: null,
      marginRate: null,
      taxClass: "exempt",
      minimumCharge: null,
      optional: false,
    });

    const saved = await north.caller.estimates.forProject({
      projectId: project.id,
      versionId: draftId,
    });
    expect(saved.version?.status).toBe("SAVED");
    expect(saved.version?.lines[0]?.customerAmount).toBe("500.00");
    expect(saved.version?.total).toBe("500.00");

    await north.caller.estimates.refresh({ id: draftId });
    const after = await north.caller.estimates.forProject({ projectId: project.id });
    const stillSaved = await north.caller.estimates.forProject({
      projectId: project.id,
      versionId: draftId,
    });
    expect(stillSaved.version?.lines[0]?.customerAmount).toBe("500.00");
    expect(after.version?.status).toBe("DRAFT");
    expect(after.version?.lines[0]?.customerAmount).toBe("1800.00");
    expect(after.canViewFinancials).toBe(true);
    const hidden = await estimator.estimates.forProject({
      projectId: project.id,
      versionId: draftId,
    });
    expect(hidden.version?.lines[0]?.customerAmount).toBe("500.00");
    expect(hidden.canViewFinancials).toBe(true);
  });

  it("prices suggested scope as unapproved and moves it into the confirmed total after approval", async () => {
    const north = await createCompany("North suggested");
    const customer = await north.caller.customers.create({
      displayName: "Suggested customer",
    });
    const property = await north.caller.properties.create({
      customerId: customer.id,
      name: "Suggested property",
      line1: "2 Test Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    const project = await north.caller.projects.create({
      customerId: customer.id,
      propertyId: property.id,
      name: "Suggested project",
    });
    await north.caller.priceBook.saveItem({
      category: "Plumbing",
      name: "Install toilet",
      unit: "ea",
      unitCost: "100",
      unitPrice: "250",
      method: "unit",
      markupRate: null,
      marginRate: null,
      taxClass: "exempt",
      minimumCharge: null,
      optional: false,
    });
    const walkthroughId = createId();
    const scopeId = createId();
    const sectionId = createId();
    const scopeItemId = createId();
    await db.walkthrough.create({
      data: {
        id: walkthroughId,
        organizationId: north.organizationId,
        projectId: project.id,
        status: "REVIEW",
        startedAt: new Date(),
      },
    });
    await db.scope.create({
      data: { id: scopeId, organizationId: north.organizationId, walkthroughId },
    });
    await db.scopeSection.create({
      data: {
        id: sectionId,
        organizationId: north.organizationId,
        scopeId,
        name: "Bath",
      },
    });
    await db.scopeItem.create({
      data: {
        id: scopeItemId,
        organizationId: north.organizationId,
        scopeId,
        sectionId,
        title: "Install toilet",
        modelTitle: "Install toilet",
          reviewState: "SUGGESTED" as const,
        requiresReview: true,
        quantity: "2",
        unit: "ea",
        quantityOrigin: "STATED",
        generation: 1,
      },
    });

    const draft = await north.caller.estimates.build({ projectId: project.id });
    expect(draft.version?.lines).toHaveLength(1);
    expect(draft.version?.lines[0]?.unapproved).toBe(true);
    expect(draft.version?.lines[0]?.customerAmount).toBe("500.00");
    expect(draft.version?.total).toBe("0.00");

    await north.caller.scope.approveItem({ id: scopeItemId });
    const approved = await north.caller.estimates.forProject({ projectId: project.id });
    expect(approved.version?.lines[0]?.unapproved).toBe(false);
    expect(approved.version?.total).toBe("500.00");
  });
});
