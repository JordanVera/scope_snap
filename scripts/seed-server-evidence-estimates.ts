/**
 * For each Evidence test project: sync walkthrough metadata, upload IMG_9755 to object
 * storage, mark the visit complete, and ensure an estimate draft exists.
 *
 * Uses walkthrough/segment ids from the booted simulator's capture.db when present.
 * Quit ScopeSnap before running if you also use seed-local-evidence.
 *
 *   pnpm --filter @scopesnap/db exec tsx ../../scripts/seed-server-evidence-estimates.ts
 */
import { execSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { config as loadEnv } from "dotenv";
import { createId } from "@scopesnap/domain";
import { getDb } from "@scopesnap/db";
import { partSizeBytes } from "@scopesnap/storage";
import { completeMediaUpload, createMediaUpload } from "../packages/api/src/services/media.ts";
import type { Actor } from "../packages/api/src/services/records.ts";
import { markUploadsComplete } from "../packages/api/src/services/scope.ts";
import { pushSync } from "../packages/api/src/services/sync.ts";
import { buildEstimateDraft } from "../packages/api/src/services/estimate.ts";

loadEnv({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env") });

const TARGET_EMAIL = "vera.jojo96@gmail.com";
const PROJECT_NAME_PREFIX = "Evidence test ";
const PROJECT_NAME_SUFFIX = " — IMG_9755 (sample)";
const VIDEO_FALLBACK = "/Users/jojovera/Downloads/IMG_9755.MOV";
const DURATION_MS = 33_325;
const BUNDLE_ID = "com.scopesnap.app";

type LocalVisit = {
  projectId: string;
  projectName: string;
  walkthroughId: string;
  segmentId: string;
  startedAt: string;
  videoPath: string;
};

function resolveDocumentsDir(): string | null {
  const fromArg = process.argv.find((arg) => arg.startsWith("--data-dir="))?.slice("--data-dir=".length);
  if (fromArg) return fromArg;
  try {
    const udid = execSync("xcrun simctl list devices booted -j", { encoding: "utf8" });
    const parsed = JSON.parse(udid) as {
      devices: Record<string, { udid: string; state: string }[]>;
    };
    const booted = Object.values(parsed.devices)
      .flat()
      .find((device) => device.state === "Booted");
    if (!booted) return null;
    const container = execSync(
      `xcrun simctl get_app_container ${booted.udid} ${BUNDLE_ID} data`,
      { encoding: "utf8" },
    ).trim();
    return path.join(container, "Documents");
  } catch {
    return null;
  }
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

function loadLocalVisits(documentsDir: string | null, fallbackMp4: string): LocalVisit[] {
  if (!documentsDir) return [];
  const dbPath = path.join(documentsDir, "SQLite", "capture.db");
  if (!existsSync(dbPath)) return [];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db
    .prepare(
      `SELECT p.project_id, p.name AS project_name, w.id AS walkthrough_id, w.started_at,
              s.id AS segment_id, s.relative_path
       FROM project_cache p
       JOIN walkthroughs w ON w.project_id = p.project_id
       JOIN segments s ON s.walkthrough_id = w.id AND s.kind = 'video'
       WHERE p.name LIKE ?
       ORDER BY p.name`,
    )
    .all(`${PROJECT_NAME_PREFIX}%${PROJECT_NAME_SUFFIX}`) as {
    project_id: string;
    project_name: string;
    walkthrough_id: string;
    started_at: string;
    segment_id: string;
    relative_path: string;
  }[];
  db.close();

  return rows.map((row) => {
    const relative = path.join(documentsDir, ...row.relative_path.split("/"));
    const videoPath = existsSync(relative) ? relative : fallbackMp4;
    return {
      projectId: row.project_id,
      projectName: row.project_name,
      walkthroughId: row.walkthrough_id,
      segmentId: row.segment_id,
      startedAt: row.started_at,
      videoPath,
    };
  });
}

async function uploadParts(filePath: string, parts: { partNumber: number; url: string }[]) {
  const size = readFileSync(filePath).length;
  const handle = openSync(filePath, "r");
  const completed: { partNumber: number; etag: string }[] = [];
  try {
    for (const part of parts.sort((a, b) => a.partNumber - b.partNumber)) {
      const start = (part.partNumber - 1) * partSizeBytes;
      const length = Math.min(partSizeBytes, size - start);
      const buffer = Buffer.alloc(length);
      readSync(handle, buffer, 0, length, start);
      const response = await fetch(part.url, { method: "PUT", body: buffer });
      if (!response.ok) {
        throw new Error(`Part ${part.partNumber} upload failed (${response.status}).`);
      }
      const etag = response.headers.get("etag");
      if (!etag) {
        throw new Error(`Part ${part.partNumber} returned no ETag.`);
      }
      completed.push({ partNumber: part.partNumber, etag });
    }
  } finally {
    closeSync(handle);
  }
  return completed;
}

async function ensureServerVisit(
  actor: Actor,
  project: { id: string; name: string },
  visit: LocalVisit | null,
  fallbackMp4: string,
): Promise<{ walkthroughId: string; segmentId: string }> {
  const db = getDb();
  const walkthroughId = visit?.walkthroughId ?? createId();
  const segmentId = visit?.segmentId ?? createId();
  const startedAt = visit?.startedAt ?? new Date().toISOString();
  const videoPath = visit?.videoPath ?? fallbackMp4;
  const byteSize = readFileSync(videoPath).length;

  await pushSync(actor, {
    operationType: "walkthrough.start",
    entityId: walkthroughId,
    idempotencyKey: `walkthrough.start:${walkthroughId}`,
    projectId: project.id,
    startedAt,
  });

  await pushSync(actor, {
    operationType: "segment.video",
    entityId: segmentId,
    idempotencyKey: `segment.video:${segmentId}`,
    walkthroughId,
    durationMs: DURATION_MS,
    startedAt,
  });

  const existingUpload = await db.mediaUpload.findFirst({
    where: {
      organizationId: actor.organizationId,
      segmentId,
      status: "COMPLETED",
    },
    select: { id: true, mediaAssetId: true },
  });

  if (!existingUpload) {
    const target = await createMediaUpload(actor, {
      idempotencyKey: `upload:${segmentId}`,
      walkthroughId,
      segmentId,
      captureEntryId: null,
      kind: "video",
      contentType: "video/mp4",
      byteSize,
    });
    if (target.status === "open") {
      const parts = await uploadParts(videoPath, target.parts);
      await completeMediaUpload(actor, target.uploadId, { parts });
    }
  }

  const endedAt = new Date().toISOString();
  await pushSync(actor, {
    operationType: "walkthrough.review",
    entityId: walkthroughId,
    idempotencyKey: `walkthrough.review:${walkthroughId}`,
    endedAt,
    interrupted: false,
  });

  await markUploadsComplete(actor, walkthroughId);

  await buildEstimateDraft({
    organizationId: actor.organizationId,
    projectId: project.id,
    actorUserId: actor.userId,
  });

  return { walkthroughId, segmentId };
}

function syncLocalOutbox(documentsDir: string | null, walkthroughId: string): void {
  if (!documentsDir) return;
  const dbPath = path.join(documentsDir, "SQLite", "capture.db");
  if (!existsSync(dbPath)) return;
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("BEGIN");
    db.prepare(
      "UPDATE walkthroughs SET status = 'review', ended_at = ?, uploads_marked = 1 WHERE id = ?",
    ).run(new Date().toISOString(), walkthroughId);
    db.prepare(
      `UPDATE outbox SET status = 'synchronized', last_error = NULL
       WHERE entity_id = ? OR entity_id IN (SELECT id FROM segments WHERE walkthrough_id = ?)`,
    ).run(walkthroughId, walkthroughId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.close();
  }
}

async function main() {
  const prisma = getDb();
  const user = await prisma.user.findFirst({
    where: { email: { equals: TARGET_EMAIL, mode: "insensitive" } },
    include: {
      memberships: { include: { organization: true } },
    },
  });
  const membership =
    user?.memberships.find((m) => m.role === "OWNER") ?? user?.memberships[0];
  if (!user || !membership) {
    throw new Error(`No DB user/membership for ${TARGET_EMAIL}`);
  }

  const actor: Actor = {
    organizationId: membership.organizationId,
    userId: user.id,
    role: membership.role,
  };

  const projects = await prisma.project.findMany({
    where: {
      organizationId: membership.organizationId,
      name: { startsWith: PROJECT_NAME_PREFIX, endsWith: PROJECT_NAME_SUFFIX },
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  if (projects.length === 0) {
    throw new Error("No Evidence test projects on the server. Run seed-local-evidence first.");
  }

  const documentsDir = resolveDocumentsDir();
  const fallbackMp4 = ensureMp4(VIDEO_FALLBACK);
  const localByProject = new Map(
    loadLocalVisits(documentsDir, fallbackMp4).map((row) => [row.projectId, row]),
  );

  console.log(`Uploading evidence + estimate drafts for ${projects.length} projects…`);

  for (const project of projects) {
    const local = localByProject.get(project.id) ?? null;
    const { walkthroughId } = await ensureServerVisit(actor, project, local, fallbackMp4);
    syncLocalOutbox(documentsDir, walkthroughId);
    console.log(`  ${project.name}`);
  }

  console.log(
    "\nDone. Each project has a gallery video, uploads marked complete, and an estimate draft (sample scope may be empty).",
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