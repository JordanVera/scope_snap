import { afterAll, describe, expect, it, vi } from "vitest";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { appRouter } from "./root";
import type { Context } from "./context";
import { applyRoomQuantities } from "./services/room-dimensions";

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

  it("includes generated scope in the draft total without per-item approval", async () => {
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
    expect(draft.version?.lines[0]?.unapproved).toBe(false);
    expect(draft.version?.lines[0]?.optional).toBe(false);
    expect(draft.version?.lines[0]?.selected).toBe(true);
    expect(draft.version?.lines[0]?.customerAmount).toBe("500.00");
    expect(draft.version?.total).toBe("500.00");
    expect(draft.version?.lines[0]?.rateSource).toBe("price_book");
    expect(scopeItemId).toBeTruthy();
  });

  it("uses a regional rate only when the price book misses, then keeps a manual price and a removal", async () => {
    const north = await createCompany("North regional");
    const south = await createCompany("South regional");
    const customer = await north.caller.customers.create({
      displayName: "Regional customer",
    });
    const property = await north.caller.properties.create({
      customerId: customer.id,
      name: "Regional property",
      line1: "9 Market Street",
      city: "Houston",
      region: "TX",
      postalCode: "77002",
    });
    const project = await north.caller.projects.create({
      customerId: customer.id,
      propertyId: property.id,
      name: "Regional project",
    });
    await north.caller.priceBook.saveItem({
      category: "Flooring",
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
    const matchedId = createId();
    const unmatchedId = createId();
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
      data: {
        id: scopeId,
        organizationId: north.organizationId,
        walkthroughId,
        finishTier: "STANDARD",
        rateLocality: "Houston, TX, 77002",
        regionalRates: {
          finishTier: "standard",
          locality: "Houston, TX, 77002",
          items: [
            {
              scopeItemId: matchedId,
              unit: "ea",
              basis: "EA",
              standardUnitPrice: "9.00",
              highEndUnitPrice: "19.00",
            },
            {
              scopeItemId: unmatchedId,
              unit: "SF",
              basis: "SF",
              standardUnitPrice: "1.25",
              highEndUnitPrice: "2.50",
            },
          ],
        },
      },
    });
    await db.scopeSection.create({
      data: {
        id: sectionId,
        organizationId: north.organizationId,
        scopeId,
        name: "Kitchen",
      },
    });
    await db.scopeItem.create({
      data: {
        id: matchedId,
        organizationId: north.organizationId,
        scopeId,
        sectionId,
        title: "Install toilet",
        modelTitle: "Install toilet",
        reviewState: "SUGGESTED",
        quantity: "2",
        unit: "ea",
        quantityOrigin: "STATED",
        generation: 1,
      },
    });
    await db.scopeItem.create({
      data: {
        id: unmatchedId,
        organizationId: north.organizationId,
        scopeId,
        sectionId,
        title: "Kitchen — Install New LVP",
        detail: "Install floating LVP.",
        modelTitle: "Kitchen — Install New LVP",
        reviewState: "SUGGESTED",
        quantity: "304",
        unit: "SF",
        quantityOrigin: "STATED",
        generation: 1,
      },
    });

    const draft = await north.caller.estimates.build({ projectId: project.id });
    const matched = draft.version?.lines.find((line) => line.productName === "Install toilet");
    const unmatched = draft.version?.lines.find((line) =>
      line.productName.includes("Install New LVP"),
    );
    expect(matched?.rateSource).toBe("price_book");
    expect(matched?.unitPrice).toBe("250.00");
    expect(unmatched?.rateSource).toBe("regional");
    expect(unmatched?.optional).toBe(false);
    expect(unmatched?.selected).toBe(true);
    expect(unmatched?.unitPrice).toBe("1.25");
    expect(unmatched?.customerAmount).toBe("380.00");

    await north.caller.estimates.setFinishTier({
      versionId: draft.version!.id,
      finishTier: "high_end",
    });
    const high = await north.caller.estimates.forProject({ projectId: project.id });
    expect(high.version?.lines.find((line) => line.id === matched?.id)?.unitPrice).toBe("250.00");
    expect(high.version?.lines.find((line) => line.id === unmatched?.id)?.unitPrice).toBe("2.50");

    await north.caller.estimates.updateLine({
      id: unmatched!.id,
      productName: unmatched!.productName,
      description: unmatched!.description,
      quantity: unmatched!.quantity ?? "304",
      unit: unmatched!.unit,
      selected: true,
      optional: false,
      priceBookItemId: null,
      unitPrice: "3.00",
      discountKind: null,
      discountValue: null,
    });
    await north.caller.estimates.build({ projectId: project.id });
    const edited = await north.caller.estimates.forProject({ projectId: project.id });
    expect(edited.version?.lines.find((line) => line.productName.includes("Install New LVP"))?.unitPrice).toBe(
      "3.00",
    );
    const matchedAfterRebuild = edited.version?.lines.find(
      (line) => line.productName === "Install toilet",
    );
    expect(matchedAfterRebuild?.id).toBe(matched?.id);

    await north.caller.estimates.removeLine({ id: matchedAfterRebuild!.id });
    await north.caller.estimates.build({ projectId: project.id });
    const removed = await north.caller.estimates.forProject({ projectId: project.id });
    expect(removed.version?.lines.some((line) => line.productName === "Install toilet")).toBe(false);

    await expect(
      south.caller.estimates.removeLine({ id: unmatched!.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      south.caller.estimates.updateLine({
        id: unmatched!.id,
        description: "Hijack",
        quantity: "1",
        unit: "ea",
        selected: true,
        optional: false,
        priceBookItemId: null,
        discountKind: null,
        discountValue: null,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("applies estimated room quantities to the draft total and keeps a contractor quantity edit", async () => {
    const north = await createCompany("Dimension estimator");
    const south = await createCompany("Other dimension company");
    const customer = await north.caller.customers.create({ displayName: "Room customer" });
    const property = await north.caller.properties.create({
      customerId: customer.id,
      name: "Room property",
      line1: "3 Test Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    const area = await north.caller.areas.create({ propertyId: property.id, name: "Kitchen" });
    const project = await north.caller.projects.create({
      name: "Room size",
      customerId: customer.id,
      propertyId: property.id,
    });
    await north.caller.priceBook.saveItem({
      category: "Flooring",
      name: "Install the flooring",
      unit: "SF",
      unitCost: "1",
      unitPrice: "2",
      method: "unit",
      markupRate: "0",
      marginRate: null,
      taxClass: "exempt",
      minimumCharge: null,
      optional: false,
    });
    const walkthroughId = createId();
    const scopeId = createId();
    const sectionId = createId();
    const floorId = createId();
    const spokenId = createId();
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
        areaId: area.id,
        name: "Kitchen",
      },
    });
    await db.roomDimension.create({
      data: {
        id: createId(),
        organizationId: north.organizationId,
        walkthroughId,
        areaId: area.id,
        length: "12",
        width: "14",
        height: "8",
        unit: "ft",
        lengthOrigin: "ESTIMATED",
        widthOrigin: "ESTIMATED",
        heightOrigin: "ESTIMATED",
        requiresReview: true,
        generation: 1,
        citedSegmentIds: [],
        citedEvidenceIds: [],
        citedMeasurementIds: [],
        citedNoteIds: [],
      },
    });
    await db.scopeItem.create({
      data: {
        id: floorId,
        organizationId: north.organizationId,
        scopeId,
        sectionId,
        title: "Install the flooring",
        modelTitle: "Install the flooring",
        reviewState: "SUGGESTED",
        requiresReview: true,
        quantity: null,
        unit: null,
        quantityOrigin: "MISSING",
        surface: "floor",
        generation: 1,
      },
    });
    await db.scopeItem.create({
      data: {
        id: spokenId,
        organizationId: north.organizationId,
        scopeId,
        sectionId,
        title: "Patch the opening",
        modelTitle: "Patch the opening",
        reviewState: "SUGGESTED",
        requiresReview: false,
        quantity: "400",
        unit: "sq ft",
        quantityOrigin: "STATED",
        surface: "explicit",
        generation: 1,
      },
    });

    await applyRoomQuantities({
      organizationId: north.organizationId,
      walkthroughId,
    });
    const floor = await db.scopeItem.findFirst({ where: { id: floorId } });
    const spoken = await db.scopeItem.findFirst({ where: { id: spokenId } });
    expect(floor?.quantity?.toString()).toBe("168");
    expect(floor?.quantityOrigin).toBe("ESTIMATED");
    expect(floor?.requiresReview).toBe(true);
    expect(spoken?.quantity?.toString()).toBe("400");

    const built = await north.caller.estimates.build({ projectId: project.id });
    await db.estimateSection.updateMany({
      where: { organizationId: north.organizationId, versionId: built.version!.id },
      data: { areaId: null },
    });
    const draft = await north.caller.estimates.forProject({ projectId: project.id });
    expect(draft.version?.sections[0]?.areaId).toBe(area.id);
    const floorLine = draft.version?.lines.find((line) => line.productName === "Install the flooring");
    expect(floorLine?.quantity).toBe("168");
    expect(floorLine?.requiresReview).toBe(true);
    expect(draft.version?.sections[0]?.dimensionsEstimated).toBe(true);
    expect(draft.version?.sections[0]?.dimensionNote).toMatch(/Estimated/);
    expect(draft.version?.sections[0]?.unit).toBe("ft");
    expect(draft.version?.total).not.toBe("0.00");

    await db.roomDimension.updateMany({
      where: { organizationId: north.organizationId, walkthroughId, areaId: area.id },
      data: { length: "3.6576", width: "4.2672", height: "2.4384", unit: "m" },
    });
    const imperial = await north.caller.estimates.forProject({ projectId: project.id });
    expect(imperial.version?.sections[0]?.unit).toBe("ft");
    expect(imperial.version?.sections[0]?.length).toBe("12");
    expect(imperial.version?.sections[0]?.width).toBe("14");
    expect(imperial.version?.sections[0]?.height).toBe("8");
    expect(imperial.version?.sections[0]?.dimensionNote).toMatch(/12 × 14 × 8 ft/);

    await north.caller.estimates.updateLine({
      id: floorLine!.id,
      productName: floorLine!.productName,
      description: floorLine!.description,
      quantity: "150",
      unit: "SF",
      selected: true,
      optional: false,
      priceBookItemId: floorLine!.priceBookItemId,
      unitPrice: floorLine!.unitPrice,
      discountKind: null,
      discountValue: null,
    });
    await north.caller.estimates.updateRoomDimensions({
      versionId: draft.version!.id,
      sectionId: draft.version!.sections[0]!.id,
      length: "10",
      width: "10",
      height: "8",
      unit: "ft",
    });
    const corrected = await north.caller.estimates.forProject({ projectId: project.id });
    expect(corrected.version?.lines.find((line) => line.id === floorLine!.id)?.quantity).toBe("150");
    expect(corrected.version?.sections[0]?.length).toBe("10");

    await expect(
      south.caller.estimates.updateRoomDimensions({
        versionId: draft.version!.id,
        sectionId: draft.version!.sections[0]!.id,
        length: "9",
        width: "9",
        height: "8",
        unit: "ft",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps a missing quantity off the draft instead of pricing it as zero", async () => {
    const north = await createCompany("Missing quantity estimator");
    const customer = await north.caller.customers.create({ displayName: "Count customer" });
    const property = await north.caller.properties.create({
      customerId: customer.id,
      name: "Count property",
      line1: "9 Count Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    });
    const project = await north.caller.projects.create({
      name: "Door paint",
      customerId: customer.id,
      propertyId: property.id,
    });
    const walkthroughId = createId();
    const scopeId = createId();
    const sectionId = createId();
    const missingId = createId();
    const zeroId = createId();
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
        id: missingId,
        organizationId: north.organizationId,
        scopeId,
        sectionId,
        title: "Paint door trim",
        modelTitle: "Paint door trim",
        reviewState: "SUGGESTED",
        requiresReview: true,
        quantity: null,
        unit: "ea",
        quantityOrigin: "MISSING",
        surface: "count",
        generation: 1,
      },
    });
    await db.scopeItem.create({
      data: {
        id: zeroId,
        organizationId: north.organizationId,
        scopeId,
        sectionId,
        title: "Skip the extra coat",
        modelTitle: "Skip the extra coat",
        reviewState: "SUGGESTED",
        requiresReview: false,
        quantity: "0",
        unit: "ea",
        quantityOrigin: "STATED",
        surface: "explicit",
        generation: 1,
      },
    });

    const draft = await north.caller.estimates.build({ projectId: project.id });
    const missing = draft.version?.lines.find((line) => line.productName === "Paint door trim");
    const zero = draft.version?.lines.find((line) => line.productName === "Skip the extra coat");
    expect(missing?.quantity).toBeNull();
    expect(missing?.customerAmount).toBeNull();
    expect(missing?.requiresReview).toBe(true);
    expect(zero?.quantity).toBe("0");
    expect(draft.version?.total).not.toBeNull();
  });
});
