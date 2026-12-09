import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { defineConfig, env } from "prisma/config";

const packageRoot = path.dirname(fileURLToPath(import.meta.url));

loadEnv({ path: path.resolve(packageRoot, "../../.env") });

export default defineConfig({
  schema: path.join(packageRoot, "prisma/schema.prisma"),
  migrations: {
    path: path.join(packageRoot, "prisma/migrations"),
  },
  datasource: {
    url: env("DIRECT_URL"),
  },
});
