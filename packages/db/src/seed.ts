import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { createId } from "@scopesnap/domain";
import { getDb } from "./index";

loadEnv({
  path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.env"),
});

const db = getDb();

const northId = createId();
const southId = createId();
const adaId = createId();
const benId = createId();
const northSettingsId = createId();
const southSettingsId = createId();

async function main() {
  await db.organization.upsert({
    where: { clerkOrganizationId: "seed_clerk_org_northline" },
    update: { name: "Northline Remodeling (sample)" },
    create: {
      id: northId,
      clerkOrganizationId: "seed_clerk_org_northline",
      name: "Northline Remodeling (sample)",
      slug: "northline-sample",
      settings: {
        create: { id: northSettingsId, currencyCode: "USD" },
      },
    },
  });

  await db.organization.upsert({
    where: { clerkOrganizationId: "seed_clerk_org_southbay" },
    update: { name: "Southbay Commercial (sample)" },
    create: {
      id: southId,
      clerkOrganizationId: "seed_clerk_org_southbay",
      name: "Southbay Commercial (sample)",
      slug: "southbay-sample",
      settings: {
        create: { id: southSettingsId, currencyCode: "USD" },
      },
    },
  });

  const north = await db.organization.findUniqueOrThrow({
    where: { clerkOrganizationId: "seed_clerk_org_northline" },
  });
  const south = await db.organization.findUniqueOrThrow({
    where: { clerkOrganizationId: "seed_clerk_org_southbay" },
  });

  await db.user.upsert({
    where: { clerkUserId: "seed_clerk_user_ada" },
    update: { email: "ada@northline.example", displayName: "Ada North (sample)" },
    create: {
      id: adaId,
      clerkUserId: "seed_clerk_user_ada",
      email: "ada@northline.example",
      displayName: "Ada North (sample)",
    },
  });

  await db.user.upsert({
    where: { clerkUserId: "seed_clerk_user_ben" },
    update: { email: "ben@southbay.example", displayName: "Ben South (sample)" },
    create: {
      id: benId,
      clerkUserId: "seed_clerk_user_ben",
      email: "ben@southbay.example",
      displayName: "Ben South (sample)",
    },
  });

  const ada = await db.user.findUniqueOrThrow({
    where: { clerkUserId: "seed_clerk_user_ada" },
  });
  const ben = await db.user.findUniqueOrThrow({
    where: { clerkUserId: "seed_clerk_user_ben" },
  });

  await db.organizationMembership.upsert({
    where: { organizationId_userId: { organizationId: north.id, userId: ada.id } },
    update: { role: "OWNER" },
    create: { id: createId(), organizationId: north.id, userId: ada.id, role: "OWNER" },
  });

  await db.organizationMembership.upsert({
    where: { organizationId_userId: { organizationId: north.id, userId: ben.id } },
    update: { role: "FIELD_TECHNICIAN" },
    create: {
      id: createId(),
      organizationId: north.id,
      userId: ben.id,
      role: "FIELD_TECHNICIAN",
    },
  });

  await db.organizationMembership.upsert({
    where: { organizationId_userId: { organizationId: south.id, userId: ben.id } },
    update: { role: "OWNER" },
    create: { id: createId(), organizationId: south.id, userId: ben.id, role: "OWNER" },
  });

  const adaNorth = await db.organizationMembership.findUniqueOrThrow({
    where: { organizationId_userId: { organizationId: north.id, userId: ada.id } },
  });
  const benSouth = await db.organizationMembership.findUniqueOrThrow({
    where: { organizationId_userId: { organizationId: south.id, userId: ben.id } },
  });

  await ensureSample({
    organizationId: north.id,
    membershipId: adaNorth.id,
    customerName: "Harbor House (sample)",
    propertyName: "Harbor House (sample)",
    line1: "18 Sample Wharf",
    city: "Portland",
    region: "ME",
    postalCode: "04101",
    rootArea: "Main floor (sample)",
    childArea: "Kitchen (sample)",
    projectName: "Harbor kitchen remodel (sample)",
  });

  await ensureSample({
    organizationId: south.id,
    membershipId: benSouth.id,
    customerName: "Pier 4 Tenant (sample)",
    propertyName: "Pier 4 (sample)",
    line1: "4 Sample Pier",
    city: "Oakland",
    region: "CA",
    postalCode: "94607",
    rootArea: "Suite 200 (sample)",
    childArea: "Open office (sample)",
    projectName: "Pier 4 tenant improvement (sample)",
  });

  console.log("Seeded fictional organizations. These Clerk ids are not live accounts.");
}

async function ensureSample(input: {
  organizationId: string;
  membershipId: string;
  customerName: string;
  propertyName: string;
  line1: string;
  city: string;
  region: string;
  postalCode: string;
  rootArea: string;
  childArea: string;
  projectName: string;
}) {
  const customer =
    (await db.customer.findFirst({
      where: { organizationId: input.organizationId, displayName: input.customerName },
    })) ??
    (await db.customer.create({
      data: {
        id: createId(),
        organizationId: input.organizationId,
        displayName: input.customerName,
        notes: "Fictional sample. Not a real customer.",
      },
    }));

  const property =
    (await db.property.findFirst({
      where: {
        organizationId: input.organizationId,
        customerId: customer.id,
        name: input.propertyName,
      },
    })) ??
    (await db.property.create({
      data: {
        id: createId(),
        organizationId: input.organizationId,
        customerId: customer.id,
        name: input.propertyName,
        line1: input.line1,
        city: input.city,
        region: input.region,
        postalCode: input.postalCode,
        country: "US",
      },
    }));

  const root =
    (await db.propertyArea.findFirst({
      where: {
        organizationId: input.organizationId,
        propertyId: property.id,
        name: input.rootArea,
      },
    })) ??
    (await db.propertyArea.create({
      data: {
        id: createId(),
        organizationId: input.organizationId,
        propertyId: property.id,
        name: input.rootArea,
        sortOrder: 0,
      },
    }));

  const child = await db.propertyArea.findFirst({
    where: {
      organizationId: input.organizationId,
      propertyId: property.id,
      name: input.childArea,
    },
  });
  if (!child) {
    await db.propertyArea.create({
      data: {
        id: createId(),
        organizationId: input.organizationId,
        propertyId: property.id,
        parentAreaId: root.id,
        name: input.childArea,
        sortOrder: 1,
      },
    });
  }

  const project =
    (await db.project.findFirst({
      where: { organizationId: input.organizationId, name: input.projectName },
    })) ??
    (await db.project.create({
      data: {
        id: createId(),
        organizationId: input.organizationId,
        customerId: customer.id,
        propertyId: property.id,
        name: input.projectName,
      },
    }));

  const assignment = await db.projectAssignment.findFirst({
    where: { projectId: project.id, membershipId: input.membershipId },
  });
  if (!assignment) {
    await db.projectAssignment.create({
      data: {
        id: createId(),
        organizationId: input.organizationId,
        projectId: project.id,
        membershipId: input.membershipId,
      },
    });
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
