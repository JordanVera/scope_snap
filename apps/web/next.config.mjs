import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
loadEnvConfig(root);

/** @type {import("next").NextConfig} */
const nextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  transpilePackages: [
    "@scopesnap/api",
    "@scopesnap/auth",
    "@scopesnap/db",
    "@scopesnap/domain",
    "@scopesnap/validators",
    "@scopesnap/design-tokens",
    "@scopesnap/storage",
  ],
};

export default nextConfig;
