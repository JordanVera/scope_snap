/**
 * Creates sample projects on the server and pre-seeded local walkthroughs with IMG_9755
 * video evidence (not submitted). Quit ScopeSnap on the simulator before running.
 *
 *   pnpm exec tsx scripts/seed-local-evidence.ts
 *   pnpm exec tsx scripts/seed-local-evidence.ts --data-dir "/path/to/simulator/.../Data/Application/.../Documents"
 */
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { config as loadEnv } from "dotenv";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { schemaV1, schemaVersion } from "../apps/mobile/src/capture/schema.ts";

loadEnv({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env") });

const TARGET_EMAIL = "vera.jojo96@gmail.com";
const PROJECT_COUNT = 10;
const PROJECT_NAME_PREFIX = "Evidence test ";
const PROJECT_NAME_SUFFIX = " — IMG_9755 (sample)";
const VIDEO_SOURCE = "/Users/jojovera/Downloads/IMG_9755.MOV";
const DURATION_MS = 33_325;
const BUNDLE_ID = "com.scopesnap.app";

function now(): string {
  return new Date().toISOString();
}

function columnNames(db: DatabaseSync, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return new Set(rows.map((row) => row.name));
}

function addColumn(db: DatabaseSync, table: string, name: string, definition: string): void {
  if (!columnNames(db, table).has(name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}

function migrateCaptureDb(db: DatabaseSync): void {
  db.exec(schemaV1);
  const current = db
    .prepare("SELECT version FROM schema_meta WHERE id = 1")
    .get() as { version: number } | undefined;
  if (!current) {
    db.prepare("INSERT INTO schema_meta (id, version) VALUES (1, 1)").run();
  }
  const version = current?.version ?? 1;
  if (version < schemaVersion) {
    addColumn(db, "entries", "version", "INTEGER NOT NULL DEFAULT 1");
    addColumn(db, "segments", "byte_size", "INTEGER");
    addColumn(db, "segments", "content_type", "TEXT");
    addColumn(db, "entries", "byte_size", "INTEGER");
    addColumn(db, "entries", "content_type", "TEXT");
    addColumn(db, "outbox", "metadata_ready", "INTEGER NOT NULL DEFAULT 0");
    addColumn(db, "outbox", "upload_id", "TEXT");
    addColumn(db, "outbox", "asset_id", "TEXT");
    addColumn(db, "walkthroughs", "uploads_marked", "INTEGER NOT NULL DEFAULT 0");
    db.exec(`
      UPDATE outbox
      SET idempotency_key = operation_type || ':' || entity_id
      WHERE idempotency_key = entity_id
    `);
    db.exec(
      "CREATE UNIQUE INDEX IF NOT EXISTS outbox_idempotency_key ON outbox(idempotency_key)",
    );
    db.prepare("UPDATE schema_meta SET version = ? WHERE id = 1").run(schemaVersion);
  }
}

function resolveDocumentsDir(): string {
  const fromArg = process.argv.find((arg) => arg.startsWith("--data-dir="))?.slice("--data-dir=".length);
  if (fromArg) {
    return fromArg;
  }
  const udid = execSync("xcrun simctl list devices booted -j", { encoding: "utf8" });
  const parsed = JSON.parse(udid) as {
    devices: Record<string, { udid: string; state: string }[]>;
  };
  const booted = Object.values(parsed.devices)
    .flat()
    .find((device) => device.state === "Booted");
  if (!booted) {
    throw new Error("No booted iOS simulator. Pass --data-dir=/path/to/Documents");
  }
  const container = execSync(
    `xcrun simctl get_app_container ${booted.udid} ${BUNDLE_ID} data`,
    { encoding: "utf8" },
  ).trim();
  return path.join(container, "Documents");
}

function ensureMp4(source: string): string {
  if (!existsSync(source)) {
    throw new Error(`Video not found: ${source}`);
  }
  if (source.toLowerCase().endsWith(".mp4")) {
    return source;
  }
  const dest = path.join("/tmp", "IMG_9755-seed.mp4");
  execSync(`ffmpeg -y -i ${JSON.stringify(source)} -c copy ${JSON.stringify(dest)}`, {
    stdio: "ignore",
  });
  return dest;
}

type SeedProject = {
  projectId: string;
  name: string;
  customerName: string;
  propertyName: string;
  organizationId: string;
  membershipId: string;
  role: string;
};

async function ensureServerProjects(
  organizationId: string,
  membershipId: string,
  role: string,
): Promise<SeedProject[]> {
  const db = getDb();
  const projects: SeedProject[] = [];

  for (let i = 1; i <= PROJECT_COUNT; i++) {
    const suffix = String(i).padStart(2, "0");
    const projectName = `${PROJECT_NAME_PREFIX}${suffix}${PROJECT_NAME_SUFFIX}`;
    const customerName = `Evidence walkthrough customer ${suffix} (sample)`;
    const propertyName = `IMG_9755 property ${suffix} (sample)`;

    const existing = await db.project.findFirst({
      where: { organizationId, name: projectName },
      select: {
        id: true,
        name: true,
        customer: { select: { displayName: true } },
        property: { select: { name: true } },
      },
    });
    if (existing) {
      projects.push({
        projectId: existing.id,
        name: existing.name,
        customerName: existing.customer.displayName,
        propertyName: existing.property.name,
        organizationId,
        membershipId,
        role,
      });
      continue;
    }

    const customerId = createId();
    const propertyId = createId();
    const projectId = createId();
    const rootAreaId = createId();

    await db.$transaction(async (tx) => {
      await tx.customer.create({
        data: {
          id: customerId,
          organizationId,
          displayName: customerName,
          notes: "Fictional sample for Evidence submit testing. Not a real customer.",
        },
      });
      await tx.property.create({
        data: {
          id: propertyId,
          organizationId,
          customerId,
          name: propertyName,
          line1: `${100 + i} Sample Lane`,
          city: "Austin",
          region: "TX",
          postalCode: "78701",
          country: "US",
        },
      });
      await tx.propertyArea.create({
        data: {
          id: rootAreaId,
          organizationId,
          propertyId,
          name: "Main level (sample)",
          sortOrder: 0,
        },
      });
      await tx.propertyArea.create({
        data: {
          id: createId(),
          organizationId,
          propertyId,
          parentAreaId: rootAreaId,
          name: "Kitchen (sample)",
          sortOrder: 1,
        },
      });
      await tx.project.create({
        data: {
          id: projectId,
          organizationId,
          customerId,
          propertyId,
          name: projectName,
        },
      });
      await tx.projectAssignment.create({
        data: {
          id: createId(),
          organizationId,
          projectId,
          membershipId,
        },
      });
    });

    projects.push({
      projectId,
      name: projectName,
      customerName,
      propertyName,
      organizationId,
      membershipId,
      role,
    });
  }
  return projects;
}

function enqueue(
  db: DatabaseSync,
  input: {
    organizationId: string;
    entityId: string;
    operationType: string;
    payload: Record<string, unknown>;
    dependencyIds: string[];
  },
): void {
  const idempotencyKey = `${input.operationType}:${input.entityId}`;
  const existing = db
    .prepare("SELECT id FROM outbox WHERE idempotency_key = ?")
    .get(idempotencyKey);
  if (existing) return;
  db.prepare(
    `INSERT INTO outbox (
      id, organization_id, entity_id, operation_type, payload, dependency_ids,
      idempotency_key, created_at, attempt_count, status, last_error, next_attempt_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'local_only', NULL, NULL)`,
  ).run(
    createId(),
    input.organizationId,
    input.entityId,
    input.operationType,
    JSON.stringify(input.payload),
    JSON.stringify(input.dependencyIds),
    idempotencyKey,
    now(),
  );
}

function seedLocalCapture(input: {
  documentsDir: string;
  mp4Path: string;
  clerkOrganizationId: string;
  role: string;
  projects: SeedProject[];
}): void {
  const sqliteDir = path.join(input.documentsDir, "SQLite");
  mkdirSync(sqliteDir, { recursive: true });
  const dbPath = path.join(sqliteDir, "capture.db");
  const db = new DatabaseSync(dbPath);
  migrateCaptureDb(db);

  const organizationId = input.projects[0]?.organizationId;
  if (!organizationId) return;

  const session = db
    .prepare(
      "SELECT organization_id, clerk_organization_id, role FROM session_cache WHERE id = 1",
    )
    .get() as
    | { organization_id: string; clerk_organization_id: string; role: string }
    | undefined;

  if (session && session.organization_id !== organizationId) {
    throw new Error(
      "Simulator session_cache is for a different company. Sign in as the target user or wipe the app data.",
    );
  }
  if (!session) {
    db.prepare(
      `INSERT INTO session_cache (id, organization_id, clerk_organization_id, role, updated_at)
       VALUES (1, ?, ?, ?, ?)`,
    ).run(organizationId, input.clerkOrganizationId, input.role, now());
  }

  const consent = db.prepare("SELECT id FROM consent LIMIT 1").get();
  if (!consent) {
    db.prepare("INSERT INTO consent (id, accepted_at) VALUES (?, ?)").run(createId(), now());
  }

  const fileSize = Number(
    execSync(`stat -f%z ${JSON.stringify(input.mp4Path)}`, { encoding: "utf8" }).trim(),
  );

  for (const project of input.projects) {
    db.prepare(
      `INSERT INTO project_cache (
        project_id, organization_id, name, customer_name, property_name, role, cached_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET
        organization_id = excluded.organization_id,
        name = excluded.name,
        customer_name = excluded.customer_name,
        property_name = excluded.property_name,
        role = excluded.role,
        cached_at = excluded.cached_at`,
    ).run(
      project.projectId,
      project.organizationId,
      project.name,
      project.customerName,
      project.propertyName,
      project.role,
      now(),
    );

    const existingVisit = db
      .prepare(
        `SELECT w.id FROM walkthroughs w
         JOIN segments s ON s.walkthrough_id = w.id
         WHERE w.project_id = ? AND w.organization_id = ? AND s.kind = 'video'
         LIMIT 1`,
      )
      .get(project.projectId, project.organizationId) as { id: string } | undefined;
    if (existingVisit) {
      console.log(`Local evidence already on phone for ${project.name} (${existingVisit.id})`);
      continue;
    }

    const walkthroughId = createId();
    const segmentId = createId();
    const filename = `${createId()}.mp4`;
    const relativePath = `walkthroughs/${walkthroughId}/${filename}`;
    const startedAt = now();

    const mediaDir = path.join(input.documentsDir, "walkthroughs", walkthroughId);
    mkdirSync(mediaDir, { recursive: true });
    copyFileSync(input.mp4Path, path.join(mediaDir, filename));

    db.exec("BEGIN");
    try {
      db.prepare(
        `INSERT INTO walkthroughs (
          id, organization_id, project_id, project_name, customer_name, property_name,
          status, started_at, ended_at, left_at, interrupted, active_area_id, active_area_name,
          uploads_marked
        ) VALUES (?, ?, ?, ?, ?, ?, 'recording', ?, NULL, NULL, 0, NULL, NULL, 0)`,
      ).run(
        walkthroughId,
        project.organizationId,
        project.projectId,
        project.name,
        project.customerName,
        project.propertyName,
        startedAt,
      );
      db.prepare(
        `INSERT INTO segments (
          id, walkthrough_id, kind, relative_path, duration_ms, started_at, created_at,
          byte_size, content_type
        ) VALUES (?, ?, 'video', ?, ?, ?, ?, ?, 'video/mp4')`,
      ).run(
        segmentId,
        walkthroughId,
        relativePath,
        DURATION_MS,
        startedAt,
        startedAt,
        fileSize,
      );
      enqueue(db, {
        organizationId: project.organizationId,
        entityId: walkthroughId,
        operationType: "walkthrough.start",
        payload: { projectId: project.projectId, status: "recording" },
        dependencyIds: [],
      });
      enqueue(db, {
        organizationId: project.organizationId,
        entityId: segmentId,
        operationType: "segment.video",
        payload: {
          walkthroughId,
          kind: "video",
          relativePath,
          durationMs: DURATION_MS,
        },
        dependencyIds: [walkthroughId],
      });
      db.exec("COMMIT");
      console.log(`Local visit ${walkthroughId} → ${project.name}`);
    } catch (error) {
      db.exec("ROLLBACK");
      rmSync(mediaDir, { recursive: true, force: true });
      throw error;
    }
  }
  db.close();
}

async function main() {
  const prisma = getDb();
  const user = await prisma.user.findFirst({
    where: { email: { equals: TARGET_EMAIL, mode: "insensitive" } },
    include: {
      memberships: {
        include: { organization: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!user?.memberships.length) {
    throw new Error(`No DB user/membership for ${TARGET_EMAIL}`);
  }
  const membership =
    user.memberships.find((m) => m.role === "OWNER") ?? user.memberships[0]!;

  console.log(
    `Server + local seed for ${TARGET_EMAIL} (${membership.organization.name})`,
  );
  const projects = await ensureServerProjects(
    membership.organizationId,
    membership.id,
    membership.role,
  );
  const documentsDir = resolveDocumentsDir();
  const mp4Path = ensureMp4(VIDEO_SOURCE);
  console.log(`Simulator documents: ${documentsDir}`);
  seedLocalCapture({
    documentsDir,
    mp4Path,
    clerkOrganizationId: membership.organization.clerkOrganizationId,
    role: membership.role,
    projects,
  });
  console.log(
    "\nDone. Relaunch ScopeSnap → Estimates → open a project → Submit evidence (video is already on the timeline).",
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await getDb().$disconnect();
  });