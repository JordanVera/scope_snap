import { afterAll, describe, expect, it } from "vitest";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { appRouter } from "./root";
import type { Context } from "./context";

const db = getDb();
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
        reviewState: "APPROVED",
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
        reviewState: "SUGGESTED",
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
