import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

const globalForPrisma = globalThis as unknown as { scopesnapDb?: PrismaClient };

export function getDb(): PrismaClient {
  if (globalForPrisma.scopesnapDb) {
    return globalForPrisma.scopesnapDb;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const adapter = new PrismaPg({ connectionString });
  const client = new PrismaClient({ adapter });
  globalForPrisma.scopesnapDb = client;
  return client;
}

export type { OrganizationRole, PrismaClient } from "./generated/prisma/client";
export { Prisma } from "./generated/prisma/client";
export { AdjustmentKind, EstimateLineType, PricingMethod } from "./generated/prisma/enums";
