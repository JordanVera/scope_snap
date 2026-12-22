import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rootEnv = path.join(root, ".env");
if (fs.existsSync(rootEnv)) {
  for (const line of fs.readFileSync(rootEnv, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }
    const separator = trimmed.indexOf("=");
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

if (!process.env.TRIGGER_SECRET_KEY) {
  console.log("Media processing is not configured. Set TRIGGER_SECRET_KEY to run the worker.");
  setInterval(() => undefined, 1 << 30);
} else {
  const child = spawn("pnpm", ["exec", "trigger", "dev"], {
    cwd: path.dirname(fileURLToPath(import.meta.url)),
    env: process.env,
    stdio: "inherit",
  });
  child.on("exit", (code) => {
    process.exit(code ?? 1);
  });
}
