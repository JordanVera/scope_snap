import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../apps/mobile");
const importStatement =
  /^import\s+(type\s+)?[\s\S]*?\sfrom\s+["']([^"']+)["']/gm;
const dynamicImport =
  /(?:import|require)\(\s*["'](@scopesnap\/(?:api|db|storage|ai|estimating))["']\s*\)/g;
const failures = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".expo") {
      continue;
    }
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) {
      continue;
    }
    const source = fs.readFileSync(fullPath, "utf8");
    const relative = path.relative(path.resolve(root, "../.."), fullPath);
    for (const match of source.matchAll(importStatement)) {
      const isTypeOnly = Boolean(match[1]);
      const specifier = match[2];
      if (specifier === "@scopesnap/db") {
        failures.push(`${relative} imports @scopesnap/db`);
      }
      if (specifier === "@scopesnap/storage") {
        failures.push(`${relative} imports @scopesnap/storage`);
      }
      if (specifier === "@scopesnap/ai") {
        failures.push(`${relative} imports @scopesnap/ai`);
      }
      if (specifier === "@scopesnap/estimating") {
        failures.push(`${relative} imports @scopesnap/estimating`);
      }
      if (specifier === "@scopesnap/api" && !isTypeOnly) {
        failures.push(`${relative} value-imports @scopesnap/api`);
      }
    }
    for (const match of source.matchAll(dynamicImport)) {
      failures.push(`${relative} dynamically imports ${match[1]}`);
    }
  }
}

walk(root);

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("Mobile import boundaries hold.");
