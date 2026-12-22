import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

const generatedClientPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "generated/prisma/internal/class.ts",
);

type CachedDb = {
  client: PrismaClient;
  stamp: string;
};

const globalForPrisma = globalThis as unknown as { scopesnapDb?: CachedDb };

function generatedClientStamp(): string {
  try {
    return String(statSync(generatedClientPath).mtimeMs);
  } catch {
    return "missing";
  }
}

function cachedClient(
  cached: CachedDb | PrismaClient | undefined,
): PrismaClient | undefined {
  if (!cached) return undefined;
  return "client" in cached ? cached.client : cached;
}

export function getDb(): PrismaClient {
  const stamp = generatedClientStamp();
  const cached = globalForPrisma.scopesnapDb as CachedDb | PrismaClient | undefined;
  if (cached && "client" in cached && cached.stamp === stamp) {
    return cached.client;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const adapter = new PrismaPg({ connectionString });
  const client = new PrismaClient({ adapter });
  globalForPrisma.scopesnapDb = { client, stamp };
  const previous = cachedClient(cached);
  if (previous && previous !== client) {
    void previous.$disconnect();
  }
  return client;
}

export type { OrganizationRole, PrismaClient } from "./generated/prisma/client";
export { Prisma } from "./generated/prisma/client";
export { AdjustmentKind, EstimateLineType, PricingMethod } from "./generated/prisma/enums";
