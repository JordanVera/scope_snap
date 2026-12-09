import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { createId } from "@scopesnap/domain";
import { getDb } from "./index";

loadEnv({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.env") });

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

  const ada = await db.user.findUniqueOrThrow({ where: { clerkUserId: "seed_clerk_user_ada" } });
  const ben = await db.user.findUniqueOrThrow({ where: { clerkUserId: "seed_clerk_user_ben" } });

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

  console.log("Seeded fictional organizations. These Clerk ids are not live accounts.");
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
