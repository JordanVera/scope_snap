import type { SQLiteDatabase } from "expo-sqlite";
import { createId } from "@scopesnap/domain";
import { getDatabase } from "./database";
import {
  canCapture,
  canEditEstimate,
  draftProjectName,
  isDocumentRelativePath,
  isMeasurementUnit,
  measurementAccepted,
  recoverWalkthrough,
  segmentSaved,
} from "./decisions";
import { commitCaptureFile, deleteCommittedFile } from "./files";
import {
  addressPendingLabel,
  formatJobAddress,
  jobAddressIsReal,
  jobDisplayName,
  readCurrentJobFix,
  reverseGeocodeFix,
  type JobAddress,
} from "./job-location";

const savedMessage = "The capture was not saved on this phone.";

type SessionRow = {
  organization_id: string;
  clerk_organization_id: string;
  role: string;
};

type ProjectRow = {
  project_id: string;
  organization_id: string;
  name: string;
  customer_name: string;
  property_name: string;
  role: string;
  property_id: string | null;
  address_line1: string | null;
  address_city: string | null;
  address_region: string | null;
  address_postal_code: string | null;
  latitude: string | null;
  longitude: string | null;
  address_locked: number | null;
  address_revision: number | null;
};

type WalkthroughRow = {
  id: string;
  organization_id: string;
  project_id: string;
  project_name: string;
  customer_name: string;
  property_name: string;
  status: string;
  interrupted: number;
  active_area_id: string | null;
  active_area_name: string | null;
};

export type CachedProjectInput = {
  projectId: string;
  organizationId: string;
  name: string;
  customerName: string;
  propertyName: string;
  propertyAddress?: string;
  role: string;
};

export type CachedAreaInput = {
  areaId: string;
  projectId: string;
  organizationId: string;
  name: string;
  parentAreaId: string | null;
};

export type CaptureProject = {
  projectId: string;
  name: string;
  customerName: string;
  propertyName: string;
};

export type OpenWalkthrough = {
  id: string;
  projectId: string;
  projectName: string;
  propertyName: string;
  status: "recording" | "review";
  interrupted: boolean;
  evidenceDraft?: boolean;
};

export type CaptureHomeData = {
  closed: boolean;
  closedReason: string | null;
  canRecord: boolean;
  projects: CaptureProject[];
  openWalkthroughs: OpenWalkthrough[];
};

export type AreaChoice = {
  areaId: string;
  name: string;
  parentAreaId: string | null;
};

export type WalkthroughView = {
  id: string;
  projectId: string;
  projectName: string;
  uploadsMarked: boolean;
  customerName: string;
  propertyName: string;
  status: "recording" | "review";
  interrupted: boolean;
  activeAreaName: string | null;
  canRecord: boolean;
  evidenceDraft: boolean;
  evidenceRevision: number;
  processedEvidenceRevision: number;
  revisionSubmitRequested: boolean;
  canEditEstimate: boolean;
};

export type TimelineRow = {
  id: string;
  kind: "video" | "voice" | "photo" | "bookmark" | "note" | "measurement" | "room";
  createdAt: string;
  detail: string | null;
  relativePath: string | null;
  syncStatus: string | null;
  syncError: string | null;
};

function now(): string {
  return new Date().toISOString();
}

function enqueue(
  db: SQLiteDatabase,
  input: {
    organizationId: string;
    entityId: string;
    operationType: string;
    payload: Record<string, unknown>;
    dependencyIds: string[];
    version?: number;
  },
): void {
  const idempotencyKey = `${input.operationType}:${input.entityId}${
    input.version === undefined ? "" : `:v${input.version}`
  }`;
  const existing = db.getFirstSync<{ id: string }>(
    "SELECT id FROM outbox WHERE idempotency_key = ?",
    [idempotencyKey],
  );
  if (existing) {
    return;
  }
  db.runSync(
    `INSERT INTO outbox (
      id, organization_id, entity_id, operation_type, payload, dependency_ids,
      idempotency_key, created_at, attempt_count, status, last_error, next_attempt_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'local_only', NULL, NULL)`,
    [
      createId(),
      input.organizationId,
      input.entityId,
      input.operationType,
      JSON.stringify(input.payload),
      JSON.stringify(input.dependencyIds),
      idempotencyKey,
      now(),
    ],
  );
}

export function readActiveOrganizationId(clerkOrganizationId: string): string | null {
  const session = readSession(getDatabase());
  return session?.clerk_organization_id === clerkOrganizationId
    ? session.organization_id
    : null;
}

export function countOutbox(organizationId: string): { waiting: number; attention: number } {
  const db = getDatabase();
  const waiting = db.getFirstSync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM outbox
     WHERE organization_id = ? AND status NOT IN ('synchronized', 'requires_attention')`,
    [organizationId],
  );
  const attention = db.getFirstSync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM outbox
     WHERE organization_id = ? AND status = 'requires_attention'`,
    [organizationId],
  );
  return { waiting: waiting?.count ?? 0, attention: attention?.count ?? 0 };
}

function readSession(db: SQLiteDatabase): SessionRow | null {
  return db.getFirstSync<SessionRow>(
    "SELECT organization_id, clerk_organization_id, role FROM session_cache WHERE id = 1",
  );
}

function requireWalkthrough(db: SQLiteDatabase, walkthroughId: string): WalkthroughRow {
  const row = db.getFirstSync<WalkthroughRow>(
    `SELECT id, organization_id, project_id, project_name, customer_name, property_name,
            status, interrupted, active_area_id, active_area_name
     FROM walkthroughs WHERE id = ?`,
    [walkthroughId],
  );
  if (!row) {
    throw new Error("This walkthrough is not on this phone.");
  }
  return row;
}

function statusOf(value: string): "recording" | "review" {
  return value === "recording" ? "recording" : "review";
}

function secondsLabel(durationMs: number | null): string | null {
  if (durationMs === null) {
    return null;
  }
  const seconds = Math.max(0, Math.round(durationMs / 1000));
  return `${seconds} seconds`;
}

function outboxState(db: SQLiteDatabase, entityId: string): { status: string | null; error: string | null } {
  const row = db.getFirstSync<{ status: string; last_error: string | null }>(
    "SELECT status, last_error FROM outbox WHERE entity_id = ? ORDER BY created_at DESC LIMIT 1",
    [entityId],
  );
  return { status: row?.status ?? null, error: row?.last_error ?? null };
}

export function hasConsent(): boolean {
  const row = getDatabase().getFirstSync<{ id: string }>("SELECT id FROM consent LIMIT 1");
  return row !== null;
}

export function acceptConsent(): void {
  const db = getDatabase();
  if (hasConsent()) {
    return;
  }
  db.runSync("INSERT INTO consent (id, accepted_at) VALUES (?, ?)", [createId(), now()]);
}

export function saveSession(input: {
  organizationId: string;
  clerkOrganizationId: string;
  role: string;
}): void {
  const db = getDatabase();
  db.runSync(
    `INSERT INTO session_cache (id, organization_id, clerk_organization_id, role, updated_at)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       organization_id = excluded.organization_id,
       clerk_organization_id = excluded.clerk_organization_id,
       role = excluded.role,
       updated_at = excluded.updated_at`,
    [input.organizationId, input.clerkOrganizationId, input.role, now()],
  );
}

export function replaceProjectCache(
  organizationId: string,
  projects: readonly CachedProjectInput[],
  areas: readonly CachedAreaInput[],
): void {
  const db = getDatabase();
  const kept = new Set(projects.map((project) => project.projectId));
  const existing = db.getAllSync<{ project_id: string }>(
    "SELECT project_id FROM project_cache WHERE organization_id = ?",
    [organizationId],
  );
  db.withTransactionSync(() => {
    for (const row of existing) {
      if (kept.has(row.project_id)) {
        continue;
      }
      const walkthrough = db.getFirstSync<{ id: string }>(
        "SELECT id FROM walkthroughs WHERE project_id = ? LIMIT 1",
        [row.project_id],
      );
      if (!walkthrough) {
        db.runSync("DELETE FROM project_cache WHERE project_id = ?", [row.project_id]);
        db.runSync("DELETE FROM area_cache WHERE project_id = ? AND origin = 'server'", [
          row.project_id,
        ]);
      }
    }
    for (const project of projects) {
      const existing = db.getFirstSync<{
        property_name: string;
        address_locked: number | null;
      }>(
        "SELECT property_name, address_locked FROM project_cache WHERE project_id = ?",
        [project.projectId],
      );
      const serverAddress = project.propertyAddress?.trim() ?? "";
      const propertyName =
        existing?.address_locked === 1
          ? existing.property_name
          : serverAddress || project.propertyName || existing?.property_name || project.name;
      db.runSync(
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
        [
          project.projectId,
          project.organizationId,
          serverAddress || project.name,
          project.customerName,
          propertyName,
          project.role,
          now(),
        ],
      );
      db.runSync("DELETE FROM area_cache WHERE project_id = ? AND origin = 'server'", [
        project.projectId,
      ]);
    }
    for (const area of areas) {
      db.runSync(
        `INSERT INTO area_cache (
          area_id, project_id, organization_id, name, parent_area_id, origin
        ) VALUES (?, ?, ?, ?, ?, 'server')
        ON CONFLICT(area_id) DO UPDATE SET
          project_id = excluded.project_id,
          organization_id = excluded.organization_id,
          name = excluded.name,
          parent_area_id = excluded.parent_area_id,
          origin = 'server'`,
        [area.areaId, area.projectId, area.organizationId, area.name, area.parentAreaId],
      );
    }
  });
}

export function loadCaptureHome(clerkOrganizationId: string | null): CaptureHomeData {
  const empty: CaptureHomeData = {
    closed: true,
    closedReason: "Choose or create a company in Settings.",
    canRecord: false,
    projects: [],
    openWalkthroughs: [],
  };
  if (!clerkOrganizationId) {
    return empty;
  }
  const db = getDatabase();
  const session = readSession(db);
  if (!session || session.clerk_organization_id !== clerkOrganizationId) {
    return {
      ...empty,
      closedReason:
        "Capture stays closed until this phone has saved your role for the active company. Open this tab while signed in and online.",
    };
  }
  const projects = db
    .getAllSync<ProjectRow>(
      `SELECT project_id, organization_id, name, customer_name, property_name, role
       FROM project_cache WHERE organization_id = ? ORDER BY name`,
      [session.organization_id],
    )
    .map((project) => ({
      projectId: project.project_id,
      name: jobDisplayName(project.property_name, project.name),
      customerName: project.customer_name,
      propertyName: jobDisplayName(project.property_name, project.name),
    }));
  const openWalkthroughs = db
    .getAllSync<WalkthroughRow & { evidence_draft: string | null }>(
      `SELECT id, organization_id, project_id, project_name, customer_name, property_name,
              status, interrupted, active_area_id, active_area_name, evidence_draft
       FROM walkthroughs
       WHERE organization_id = ? AND left_at IS NULL
       ORDER BY started_at DESC`,
      [session.organization_id],
    )
    .map((row) => ({
      id: row.id,
      projectId: row.project_id,
      projectName: jobDisplayName(row.property_name, row.project_name),
      propertyName: jobDisplayName(row.property_name, row.project_name),
      status: statusOf(row.status),
      interrupted: row.interrupted === 1,
      evidenceDraft: row.evidence_draft !== null,
    }));
  return {
    closed: false,
    closedReason: null,
    canRecord: canCapture(session.role),
    projects,
    openWalkthroughs,
  };
}

export function latestLocalReview(clerkOrganizationId: string): OpenWalkthrough | null {
  const organizationId = readActiveOrganizationId(clerkOrganizationId);
  if (!organizationId) return null;
  const row = getDatabase().getFirstSync<WalkthroughRow>(
    `SELECT id, project_id, project_name, property_name, status, interrupted
       FROM walkthroughs WHERE organization_id = ? AND status = 'review'
       ORDER BY ended_at DESC, started_at DESC LIMIT 1`,
    [organizationId],
  );
  return row
    ? {
        id: row.id,
        projectId: row.project_id,
        projectName: jobDisplayName(row.property_name, row.project_name),
        propertyName: jobDisplayName(row.property_name, row.project_name),
        status: statusOf(row.status),
        interrupted: row.interrupted === 1,
      }
    : null;
}

export function getCompanyWalkthrough(
  clerkOrganizationId: string,
  walkthroughId: string,
): WalkthroughView | null {
  const organizationId = readActiveOrganizationId(clerkOrganizationId);
  if (!organizationId) return null;
  const row = getDatabase().getFirstSync<{ id: string }>(
    "SELECT id FROM walkthroughs WHERE id = ? AND organization_id = ?",
    [walkthroughId, organizationId],
  );
  return row ? getWalkthrough(row.id) : null;
}

export function walkthroughSyncStatus(walkthroughId: string): string | null {
  return (
    getDatabase().getFirstSync<{ status: string }>(
      "SELECT status FROM outbox WHERE entity_id = ? AND operation_type = 'walkthrough.start'",
      [walkthroughId],
    )?.status ?? null
  );
}

/**
 * How many outbox rows for a visit have not reached the server yet. Zero means every item and
 * file is uploaded. An unreadable count reports one so nothing is called done by mistake.
 */
export function visitUploadsRemaining(walkthroughId: string): number {
  const waiting = getDatabase().getFirstSync<{ count: number }>(
    `WITH removed AS (
       SELECT entity_id, acknowledged FROM evidence_removals WHERE walkthrough_id = ?1
     )
     SELECT
       (SELECT COUNT(*) FROM outbox
        WHERE status NOT IN ('uploaded', 'processing', 'synchronized')
          AND entity_id NOT IN (SELECT entity_id FROM removed)
          AND (entity_id = ?1
            OR entity_id IN (SELECT id FROM segments WHERE walkthrough_id = ?1)
            OR entity_id IN (
              SELECT id FROM entries WHERE walkthrough_id = ?1 AND
              (segment_id IS NULL OR segment_id NOT IN (SELECT entity_id FROM removed))
            )))
       + (SELECT COUNT(*) FROM removed WHERE acknowledged = 0) AS count`,
    [walkthroughId],
  );
  return waiting?.count ?? 1;
}

export function listAreas(projectId: string): AreaChoice[] {
  return getDatabase()
    .getAllSync<{ area_id: string; name: string; parent_area_id: string | null }>(
      `SELECT area_id, name, parent_area_id FROM area_cache
       WHERE project_id = ? ORDER BY name`,
      [projectId],
    )
    .map((area) => ({
      areaId: area.area_id,
      name: area.name,
      parentAreaId: area.parent_area_id,
    }));
}

let recoveredThisProcess = false;

export function recoverInterruptedWalkthroughs(): string[] {
  if (recoveredThisProcess) {
    return [];
  }
  recoveredThisProcess = true;
  const db = getDatabase();
  const rows = db.getAllSync<{ id: string }>(
    "SELECT id FROM walkthroughs WHERE status = 'recording' AND evidence_draft IS NULL",
  );
    const recoveredIds: string[] = [];
  for (const row of rows) {
    const segments = db.getAllSync<{ id: string }>(
      "SELECT id FROM segments WHERE walkthrough_id = ?",
      [row.id],
    );
    const decision = recoverWalkthrough({
      status: "recording",
      committedSegmentIds: segments.map((segment) => segment.id),
      unfinishedFile: true,
    });
    const full = requireWalkthrough(db, row.id);
    db.withTransactionSync(() => {
      db.runSync(
        "UPDATE walkthroughs SET status = ?, interrupted = 1, ended_at = COALESCE(ended_at, ?) WHERE id = ? AND status = 'recording'",
        [decision.status, now(), row.id],
      );
      enqueue(db, {
        organizationId: full.organization_id,
        entityId: full.id,
        operationType: "walkthrough.review",
        payload: { status: "review" },
        dependencyIds: [],
      });
    });
    recoveredIds.push(row.id);
  }
  return recoveredIds;
}

function insertWalkthrough(
  db: SQLiteDatabase,
  session: SessionRow,
  project: ProjectRow,
  dependencyIds: string[],
  evidenceDraft: "new_project" | "estimate" | null = null,
): string {
  const id = createId();
  const startedAt = now();
  db.runSync(
    `INSERT INTO walkthroughs (
      id, organization_id, project_id, project_name, customer_name, property_name,
      status, started_at, ended_at, left_at, interrupted, active_area_id, active_area_name,
      evidence_draft
    ) VALUES (?, ?, ?, ?, ?, ?, 'recording', ?, NULL, NULL, 0, NULL, NULL, ?)`,
    [
      id,
      session.organization_id,
      project.project_id,
      project.name,
      project.customer_name,
      project.property_name,
      startedAt,
      evidenceDraft,
    ],
  );
  enqueue(db, {
    organizationId: session.organization_id,
    entityId: id,
    operationType: "walkthrough.start",
    payload: { projectId: project.project_id, status: "recording" },
    dependencyIds,
  });
  return id;
}

function mediaCount(db: SQLiteDatabase, walkthroughId: string): number {
  const segments = db.getFirstSync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM segments WHERE walkthrough_id = ?
     AND id NOT IN (SELECT entity_id FROM evidence_removals WHERE walkthrough_id = segments.walkthrough_id)`,
    [walkthroughId],
  );
  const photos = db.getFirstSync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM entries WHERE walkthrough_id = ? AND type = 'photo'
     AND id NOT IN (SELECT entity_id FROM evidence_removals WHERE walkthrough_id = entries.walkthrough_id)`,
    [walkthroughId],
  );
  return (segments?.count ?? 0) + (photos?.count ?? 0);
}

export function walkthroughHasMedia(walkthroughId: string): boolean {
  return mediaCount(getDatabase(), walkthroughId) > 0;
}

/** Prefer a visit that already has evidence, then an open recording, then the latest review. */
export function walkthroughForProject(projectId: string): string | null {
  const db = getDatabase();
  const session = readSession(db);
  if (!session) {
    return null;
  }
  const rows = db.getAllSync<{ id: string; status: string; started_at: string }>(
    `SELECT id, status, started_at FROM walkthroughs
     WHERE project_id = ? AND organization_id = ?
     ORDER BY started_at DESC`,
    [projectId, session.organization_id],
  );
  const recordingWithMedia = rows.find(
    (row) => row.status === "recording" && mediaCount(db, row.id) > 0,
  );
  if (recordingWithMedia) {
    return recordingWithMedia.id;
  }
  const withMedia = rows.find((row) => mediaCount(db, row.id) > 0);
  if (withMedia) {
    return withMedia.id;
  }
  const recording = rows.find((row) => row.status === "recording");
  return recording?.id ?? rows[0]?.id ?? null;
}

function rememberSynced(
  db: SQLiteDatabase,
  input: {
    organizationId: string;
    entityId: string;
    operationType: string;
    payload: Record<string, unknown>;
  },
): void {
  const idempotencyKey = `${input.operationType}:${input.entityId}`;
  const existing = db.getFirstSync<{ id: string }>(
    "SELECT id FROM outbox WHERE idempotency_key = ?",
    [idempotencyKey],
  );
  if (existing) {
    return;
  }
  db.runSync(
    `INSERT INTO outbox (
      id, organization_id, entity_id, operation_type, payload, dependency_ids,
      idempotency_key, created_at, attempt_count, status, last_error, next_attempt_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'synchronized', NULL, NULL)`,
    [
      createId(),
      input.organizationId,
      input.entityId,
      input.operationType,
      JSON.stringify(input.payload),
      JSON.stringify([]),
      idempotencyKey,
      now(),
    ],
  );
}

export function rememberServerWalkthrough(input: {
  id: string;
  projectId: string;
  status: "recording" | "review";
  startedAt: string;
  endedAt: string | null;
  interrupted: boolean;
  uploadsMarked: boolean;
}): void {
  const db = getDatabase();
  const session = readSession(db);
  if (!session) {
    throw new Error("This project is not on this phone.");
  }
  const project = db.getFirstSync<ProjectRow>(
    `SELECT project_id, organization_id, name, customer_name, property_name, role
     FROM project_cache WHERE project_id = ? AND organization_id = ?`,
    [input.projectId, session.organization_id],
  );
  if (!project) {
    throw new Error("This project is not on this phone.");
  }
  const existing = db.getFirstSync<{ id: string; status: string }>(
    "SELECT id, status FROM walkthroughs WHERE id = ?",
    [input.id],
  );
  if (!existing) {
    db.runSync(
      `INSERT INTO walkthroughs (
        id, organization_id, project_id, project_name, customer_name, property_name,
        status, started_at, ended_at, left_at, interrupted, active_area_id, active_area_name,
        uploads_marked
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, ?)`,
      [
        input.id,
        session.organization_id,
        project.project_id,
        project.name,
        project.customer_name,
        project.property_name,
        input.status,
        input.startedAt,
        input.endedAt,
        input.interrupted ? 1 : 0,
        input.uploadsMarked ? 1 : 0,
      ],
    );
  } else if (existing.status !== "recording") {
    db.runSync(
      `UPDATE walkthroughs
       SET status = ?, ended_at = COALESCE(ended_at, ?), interrupted = ?, uploads_marked = ?
       WHERE id = ?`,
      [
        input.status,
        input.endedAt,
        input.interrupted ? 1 : 0,
        input.uploadsMarked ? 1 : 0,
        input.id,
      ],
    );
  }
  rememberSynced(db, {
    organizationId: session.organization_id,
    entityId: input.id,
    operationType: "walkthrough.start",
    payload: { projectId: input.projectId, status: input.status },
  });
}

export function rememberServerSegment(input: {
  id: string;
  walkthroughId: string;
  kind: "video" | "voice";
  relativePath: string;
  durationMs: number | null;
  startedAt: string;
}): void {
  const db = getDatabase();
  const walkthrough = requireWalkthrough(db, input.walkthroughId);
  const existing = db.getFirstSync<{ id: string }>(
    "SELECT id FROM segments WHERE id = ?",
    [input.id],
  );
  if (!existing) {
    db.runSync(
      `INSERT INTO segments (
        id, walkthrough_id, kind, relative_path, duration_ms, started_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.walkthroughId,
        input.kind,
        input.relativePath,
        input.durationMs,
        input.startedAt,
        input.startedAt,
      ],
    );
  }
  rememberSynced(db, {
    organizationId: walkthrough.organization_id,
    entityId: input.id,
    operationType: input.kind === "video" ? "segment.video" : "segment.voice",
    payload: {
      walkthroughId: input.walkthroughId,
      kind: input.kind,
      relativePath: input.relativePath,
      durationMs: input.durationMs,
    },
  });
}

export function rememberServerPhoto(input: {
  id: string;
  walkthroughId: string;
  relativePath: string;
  createdAt: string;
}): void {
  const db = getDatabase();
  const walkthrough = requireWalkthrough(db, input.walkthroughId);
  const existing = db.getFirstSync<{ id: string }>(
    "SELECT id FROM entries WHERE id = ?",
    [input.id],
  );
  if (!existing) {
    db.runSync(
      `INSERT INTO entries (
        id, walkthrough_id, type, segment_id, offset_ms, area_id, text, measurement, unit,
        relative_path, created_at, version
      ) VALUES (?, ?, 'photo', NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, 1)`,
      [input.id, input.walkthroughId, input.relativePath, input.createdAt],
    );
  }
  rememberSynced(db, {
    organizationId: walkthrough.organization_id,
    entityId: input.id,
    operationType: "entry.photo",
    payload: { walkthroughId: input.walkthroughId, type: "photo" },
  });
}

export function startWalkthrough(projectId: string, evidenceDraft = false): string {
  const db = getDatabase();
  const session = readSession(db);
  if (!session || !canCapture(session.role)) {
    throw new Error("Your role cannot record.");
  }
  if (!evidenceDraft && !hasConsent()) {
    throw new Error("Accept the recording notice first.");
  }
  const project = db.getFirstSync<ProjectRow>(
    `SELECT project_id, organization_id, name, customer_name, property_name, role
     FROM project_cache WHERE project_id = ? AND organization_id = ?`,
    [projectId, session.organization_id],
  );
  if (!project) {
    throw new Error("This project is not on this phone.");
  }
  let id = "";
  db.withTransactionSync(() => {
    const existing = evidenceDraft
      ? db.getFirstSync<{ id: string }>(
          `SELECT id FROM walkthroughs
           WHERE organization_id = ? AND project_id = ? AND evidence_draft IS NOT NULL
           ORDER BY started_at DESC LIMIT 1`,
          [session.organization_id, projectId],
        )
      : null;
    id = existing?.id ?? insertWalkthrough(db, session, project, [], evidenceDraft ? "estimate" : null);
  });
  return id;
}

function addressPayload(address: JobAddress | null): Record<string, string> {
  if (!jobAddressIsReal(address) || !address) {
    return {};
  }
  return {
    line1: address.line1,
    city: address.city,
    region: address.region,
    postalCode: address.postalCode,
  };
}

function readProjectAddress(db: SQLiteDatabase, projectId: string): ProjectRow | null {
  return db.getFirstSync<ProjectRow>(
    `SELECT project_id, organization_id, name, customer_name, property_name, role, property_id,
            address_line1, address_city, address_region, address_postal_code, latitude, longitude,
            address_locked, address_revision
     FROM project_cache WHERE project_id = ?`,
    [projectId],
  );
}

function writeLocalAddress(
  db: SQLiteDatabase,
  project: ProjectRow,
  address: JobAddress | null,
  locked: boolean,
): void {
  const formatted = formatJobAddress(address);
  const label = formatted || draftProjectName(null, new Date());
  const propertyName = formatted || addressPendingLabel();
  db.runSync(
    `UPDATE project_cache
     SET name = ?, property_name = ?, address_line1 = ?, address_city = ?, address_region = ?,
         address_postal_code = ?, address_locked = ?
     WHERE project_id = ?`,
    [
      label,
      propertyName,
      address?.line1 ?? null,
      address?.city ?? null,
      address?.region ?? null,
      address?.postalCode ?? null,
      locked ? 1 : 0,
      project.project_id,
    ],
  );
  db.runSync(
    `UPDATE walkthroughs SET project_name = ?, property_name = ? WHERE project_id = ?`,
    [label, propertyName, project.project_id],
  );
}

function queueAddressSync(
  db: SQLiteDatabase,
  session: SessionRow,
  project: ProjectRow,
  address: JobAddress,
): void {
  const formatted = formatJobAddress(address) || draftProjectName(null, new Date());
  const draft = db.getFirstSync<{ id: string; payload: string; metadata_ready: number }>(
    `SELECT id, payload, metadata_ready FROM outbox
     WHERE entity_id = ? AND operation_type = 'project.draft'`,
    [project.project_id],
  );
  if (draft && draft.metadata_ready !== 1) {
    try {
      const payload = JSON.parse(draft.payload) as Record<string, unknown>;
      db.runSync("UPDATE outbox SET payload = ? WHERE id = ?", [
        JSON.stringify({
          ...payload,
          name: formatted,
          ...addressPayload(address),
        }),
        draft.id,
      ]);
    } catch {
      // Keep the original draft payload if it cannot be read.
    }
    return;
  }
  const propertyId = project.property_id;
  if (!propertyId) {
    return;
  }
  const pending = db.getFirstSync<{ id: string }>(
    `SELECT id FROM outbox
     WHERE entity_id = ? AND operation_type = 'property.address' AND metadata_ready = 0`,
    [propertyId],
  );
  const payload = {
    projectId: project.project_id,
    name: formatted,
    line1: address.line1,
    city: address.city,
    region: address.region,
    postalCode: address.postalCode,
  };
  if (pending) {
    db.runSync("UPDATE outbox SET payload = ? WHERE id = ?", [
      JSON.stringify(payload),
      pending.id,
    ]);
    return;
  }
  const revision = (project.address_revision ?? 0) + 1;
  db.runSync("UPDATE project_cache SET address_revision = ? WHERE project_id = ?", [
    revision,
    project.project_id,
  ]);
  enqueue(db, {
    organizationId: session.organization_id,
    entityId: propertyId,
    operationType: "property.address",
    payload,
    dependencyIds: [project.project_id],
    version: revision,
  });
}

/**
 * Capture starts a draft job and a walkthrough together, with no network. The draft reaches the
 * server first in the outbox, so a visit recorded offline still lands under a real job. The
 * address is filled from the current location when it is available.
 */
export function startQuickWalkthrough(
  address: JobAddress | null = null,
  evidenceDraft = false,
): string {
  const db = getDatabase();
  const session = readSession(db);
  if (!session || !canCapture(session.role)) {
    throw new Error("Your role cannot record.");
  }
  if (!evidenceDraft && !hasConsent()) {
    throw new Error("Accept the recording notice first.");
  }
  const formatted = formatJobAddress(address);
  const projectId = createId();
  const propertyId = createId();
  const name = draftProjectName(formatted || null, new Date());
  const propertyName = formatted || addressPendingLabel();
  const project: ProjectRow = {
    project_id: projectId,
    organization_id: session.organization_id,
    name,
    customer_name: "",
    property_name: propertyName,
    role: session.role,
    property_id: propertyId,
    address_line1: address?.line1 ?? null,
    address_city: address?.city ?? null,
    address_region: address?.region ?? null,
    address_postal_code: address?.postalCode ?? null,
    latitude: null,
    longitude: null,
    address_locked: 0,
    address_revision: 0,
  };
  let id = "";
  let reusedProjectId: string | null = null;
  db.withTransactionSync(() => {
    if (evidenceDraft) {
      const existing = db.getFirstSync<{ id: string; project_id: string }>(
        `SELECT id, project_id FROM walkthroughs WHERE organization_id = ? AND evidence_draft = 'new_project'
         ORDER BY started_at DESC LIMIT 1`,
        [session.organization_id],
      );
      if (existing) {
        id = existing.id;
        reusedProjectId = existing.project_id;
        return;
      }
    }
    db.runSync(
      `INSERT INTO project_cache (
        project_id, organization_id, name, customer_name, property_name, role, cached_at,
        property_id, address_line1, address_city, address_region, address_postal_code,
        address_locked, address_revision
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
      [
        project.project_id,
        project.organization_id,
        project.name,
        project.customer_name,
        project.property_name,
        project.role,
        now(),
        propertyId,
        project.address_line1,
        project.address_city,
        project.address_region,
        project.address_postal_code,
      ],
    );
    enqueue(db, {
      organizationId: session.organization_id,
      entityId: projectId,
      operationType: "project.draft",
      payload: {
        customerId: createId(),
        propertyId,
        name,
        ...addressPayload(address),
      },
      dependencyIds: [],
    });
    id = insertWalkthrough(db, session, project, [projectId], evidenceDraft ? "new_project" : null);
  });
  if (reusedProjectId && jobAddressIsReal(address) && address) {
    applyJobAddress(reusedProjectId, address);
  }
  return id;
}

export function saveJobFix(
  projectId: string,
  fix: { latitude: string | null; longitude: string | null },
): void {
  getDatabase().runSync(
    "UPDATE project_cache SET latitude = ?, longitude = ? WHERE project_id = ?",
    [fix.latitude, fix.longitude, projectId],
  );
}

export function applyJobAddress(
  projectId: string,
  address: JobAddress,
  locked = false,
): void {
  if (!jobAddressIsReal(address)) {
    return;
  }
  const db = getDatabase();
  const session = readSession(db);
  const project = readProjectAddress(db, projectId);
  if (!session || !project || project.organization_id !== session.organization_id) {
    return;
  }
  if (project.address_locked === 1 && !locked) {
    return;
  }
  db.withTransactionSync(() => {
    writeLocalAddress(db, project, address, locked || project.address_locked === 1);
    const updated = readProjectAddress(db, projectId);
    if (updated) {
      queueAddressSync(db, session, updated, address);
    }
  });
}

export async function fillWalkthroughAddress(walkthroughId: string): Promise<void> {
  const walkthrough = getWalkthrough(walkthroughId);
  if (!walkthrough) {
    return;
  }
  const project = readProjectAddress(getDatabase(), walkthrough.projectId);
  if (!project || project.address_locked === 1) {
    return;
  }
  if (jobAddressIsReal({
    line1: project.address_line1 ?? "",
    city: project.address_city ?? "",
    region: project.address_region ?? "",
    postalCode: project.address_postal_code ?? "",
  })) {
    return;
  }
  let address: JobAddress | null = null;
  if (project.latitude && project.longitude) {
    address = await reverseGeocodeFix(project.latitude, project.longitude);
  }
  if (!jobAddressIsReal(address)) {
    const fix = await readCurrentJobFix();
    saveJobFix(walkthrough.projectId, fix);
    address = fix.address;
  }
  if (address && jobAddressIsReal(address)) {
    applyJobAddress(walkthrough.projectId, address);
  }
}

/** Whether this phone can start a capture job without a network. */
export function canStartQuick(clerkOrganizationId: string): boolean {
  const session = readSession(getDatabase());
  return session?.clerk_organization_id === clerkOrganizationId && canCapture(session.role);
}

export function getWalkthrough(walkthroughId: string): WalkthroughView | null {
  const db = getDatabase();
  const row = db.getFirstSync<WalkthroughRow & {
    uploads_marked: number;
    evidence_draft: string | null;
    evidence_revision: number;
    processed_evidence_revision: number;
    revision_submit_requested: number;
  }>(
    `SELECT id, organization_id, project_id, project_name, customer_name, property_name,
            status, interrupted, active_area_id, active_area_name, uploads_marked,
            evidence_draft, evidence_revision, processed_evidence_revision, revision_submit_requested
     FROM walkthroughs WHERE id = ?`,
    [walkthroughId],
  );
  if (!row) {
    return null;
  }
  const session = readSession(db);
  const sameCompany = session?.organization_id === row.organization_id;
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: jobDisplayName(row.property_name, row.project_name),
    uploadsMarked: row.uploads_marked === 1,
    customerName: row.customer_name,
    propertyName: jobDisplayName(row.property_name, row.project_name),
    status: statusOf(row.status),
    interrupted: row.interrupted === 1,
    activeAreaName: row.active_area_name,
    canRecord: sameCompany && canCapture(session?.role ?? null),
    evidenceDraft: row.evidence_draft !== null,
    evidenceRevision: row.evidence_revision,
    processedEvidenceRevision: row.processed_evidence_revision,
    revisionSubmitRequested: row.revision_submit_requested === 1,
    canEditEstimate: sameCompany && canEditEstimate(session?.role ?? null),
  };
}

export function listTimeline(walkthroughId: string): TimelineRow[] {
  const db = getDatabase();
  const segments = db.getAllSync<{
    id: string;
    kind: string;
    duration_ms: number | null;
    relative_path: string;
    created_at: string;
  }>(
    `SELECT id, kind, duration_ms, relative_path, created_at FROM segments WHERE walkthrough_id = ?
     AND id NOT IN (SELECT entity_id FROM evidence_removals WHERE walkthrough_id = segments.walkthrough_id)`,
    [walkthroughId],
  );
  const entries = db.getAllSync<{
    id: string;
    type: string;
    text: string | null;
    measurement: string | null;
    unit: string | null;
    relative_path: string | null;
    created_at: string;
  }>(
    `SELECT id, type, text, measurement, unit, relative_path, created_at FROM entries WHERE walkthrough_id = ?
     AND id NOT IN (SELECT entity_id FROM evidence_removals WHERE walkthrough_id = entries.walkthrough_id)
     AND (segment_id IS NULL OR type != 'bookmark'
          OR segment_id NOT IN (SELECT entity_id FROM evidence_removals WHERE walkthrough_id = entries.walkthrough_id))`,
    [walkthroughId],
  );
  const rows: TimelineRow[] = [];
  for (const segment of segments) {
    const kind = segment.kind === "voice" ? "voice" : "video";
    const sync = outboxState(db, segment.id);
    rows.push({
      id: segment.id,
      kind,
      createdAt: segment.created_at,
      detail: secondsLabel(segment.duration_ms),
      relativePath: segment.relative_path,
      syncStatus: sync.status,
      syncError: sync.error,
    });
  }
  for (const entry of entries) {
    const kind = entry.type;
    if (
      kind !== "photo" &&
      kind !== "bookmark" &&
      kind !== "note" &&
      kind !== "measurement" &&
      kind !== "room"
    ) {
      continue;
    }
    let detail: string | null = entry.text;
    if (kind === "bookmark") {
      detail = "A photo was not taken.";
    }
    if (kind === "measurement" && entry.measurement && entry.unit) {
      detail = `${entry.measurement} ${entry.unit}`;
    }
    const sync = outboxState(db, entry.id);
    rows.push({
      id: entry.id,
      kind,
      createdAt: entry.created_at,
      detail,
      relativePath: entry.relative_path,
      syncStatus: sync.status,
      syncError: sync.error,
    });
  }
  rows.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  return rows;
}

export function finishWalkthrough(walkthroughId: string): void {
  const db = getDatabase();
  const row = requireWalkthrough(db, walkthroughId);
  const endedAt = now();
  db.withTransactionSync(() => {
    db.runSync(
      "UPDATE walkthroughs SET status = 'review', ended_at = ?, evidence_draft = NULL WHERE id = ?",
      [endedAt, walkthroughId],
    );
    enqueue(db, {
      organizationId: row.organization_id,
      entityId: walkthroughId,
      operationType: "walkthrough.review",
      payload: { status: "review" },
      dependencyIds: [],
    });
  });
}

export function leaveWalkthrough(walkthroughId: string): void {
  getDatabase().runSync("UPDATE walkthroughs SET left_at = ? WHERE id = ?", [
    now(),
    walkthroughId,
  ]);
}

export function addLocalArea(projectId: string, name: string): { areaId: string; name: string } {
  const label = name.trim();
  if (!label) {
    throw new Error("Enter a room name.");
  }
  const db = getDatabase();
  const project = db.getFirstSync<ProjectRow>(
    `SELECT project_id, organization_id, name, customer_name, property_name, role
     FROM project_cache WHERE project_id = ?`,
    [projectId],
  );
  if (!project) {
    throw new Error("This project is not on this phone.");
  }
  const areaId = createId();
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO area_cache (area_id, project_id, organization_id, name, parent_area_id, origin)
       VALUES (?, ?, ?, ?, NULL, 'local')`,
      [areaId, project.project_id, project.organization_id, label],
    );
    enqueue(db, {
      organizationId: project.organization_id,
      entityId: areaId,
      operationType: "area.local",
      payload: { projectId: project.project_id, name: label },
      dependencyIds: [project.project_id],
    });
  });
  return { areaId, name: label };
}

function insertEntry(
  db: SQLiteDatabase,
  input: {
    walkthrough: WalkthroughRow;
    type: "photo" | "bookmark" | "note" | "measurement" | "room";
    segmentId?: string | null;
    offsetMs?: number | null;
    areaId?: string | null;
    text?: string | null;
    measurement?: string | null;
    unit?: string | null;
    relativePath?: string | null;
    createdAt?: string;
    dependencyIds?: string[];
  },
): string {
  const id = createId();
  const createdAt = input.createdAt ?? now();
  const version = input.type === "note" || input.type === "measurement" ? 1 : null;
  db.runSync(
    `INSERT INTO entries (
      id, walkthrough_id, type, segment_id, offset_ms, area_id, text, measurement, unit, relative_path, created_at, version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.walkthrough.id,
      input.type,
      input.segmentId ?? null,
      input.offsetMs ?? null,
      input.areaId ?? null,
      input.text ?? null,
      input.measurement ?? null,
      input.unit ?? null,
      input.relativePath ?? null,
      createdAt,
      version ?? 1,
    ],
  );
  enqueue(db, {
    organizationId: input.walkthrough.organization_id,
    entityId: id,
    operationType: `entry.${input.type}`,
    payload: {
      walkthroughId: input.walkthrough.id,
      type: input.type,
      segmentId: input.segmentId ?? null,
      offsetMs: input.offsetMs ?? null,
      areaId: input.areaId ?? null,
      text: input.text ?? null,
      measurement: input.measurement ?? null,
      unit: input.unit ?? null,
    },
    dependencyIds: input.dependencyIds ?? [input.walkthrough.id],
    ...(version === null ? {} : { version }),
  });
  return id;
}

async function commitRelativeFile(
  walkthroughId: string,
  cacheUri: string,
  fallbackExtension: string,
): Promise<string> {
  const relativePath = await commitCaptureFile(walkthroughId, cacheUri, fallbackExtension);
  if (!segmentSaved({ path: relativePath, committed: true }) || !isDocumentRelativePath(relativePath)) {
    deleteCommittedFile(relativePath);
    throw new Error(savedMessage);
  }
  return relativePath;
}

export async function saveVideoSegment(input: {
  walkthroughId: string;
  cacheUri: string;
  startedAt: string;
  durationMs: number;
  bookmarks: readonly { offsetMs: number }[];
}): Promise<void> {
  const relativePath = await commitRelativeFile(input.walkthroughId, input.cacheUri, "mp4");
  try {
    const db = getDatabase();
    const walkthrough = requireWalkthrough(db, input.walkthroughId);
    const segmentId = createId();
    db.withTransactionSync(() => {
      db.runSync(
        `INSERT INTO segments (
          id, walkthrough_id, kind, relative_path, duration_ms, started_at, created_at
        ) VALUES (?, ?, 'video', ?, ?, ?, ?)`,
        [segmentId, walkthrough.id, relativePath, input.durationMs, input.startedAt, input.startedAt],
      );
      enqueue(db, {
        organizationId: walkthrough.organization_id,
        entityId: segmentId,
        operationType: "segment.video",
        payload: {
          walkthroughId: walkthrough.id,
          kind: "video",
          relativePath,
          durationMs: input.durationMs,
        },
        dependencyIds: [walkthrough.id],
      });
      for (const bookmark of input.bookmarks) {
        insertEntry(db, {
          walkthrough,
          type: "bookmark",
          segmentId,
          offsetMs: bookmark.offsetMs,
          text: "A photo was not taken.",
          createdAt: new Date(new Date(input.startedAt).getTime() + bookmark.offsetMs).toISOString(),
        });
      }
    });
  } catch {
    deleteCommittedFile(relativePath);
    throw new Error(savedMessage);
  }
}

export async function saveVoiceSegment(input: {
  walkthroughId: string;
  cacheUri: string;
  startedAt: string;
  durationMs: number;
}): Promise<void> {
  const relativePath = await commitRelativeFile(input.walkthroughId, input.cacheUri, "m4a");
  const db = getDatabase();
  const walkthrough = requireWalkthrough(db, input.walkthroughId);
  const segmentId = createId();
  try {
    db.withTransactionSync(() => {
      db.runSync(
        `INSERT INTO segments (
          id, walkthrough_id, kind, relative_path, duration_ms, started_at, created_at
        ) VALUES (?, ?, 'voice', ?, ?, ?, ?)`,
        [segmentId, walkthrough.id, relativePath, input.durationMs, input.startedAt, input.startedAt],
      );
      enqueue(db, {
        organizationId: walkthrough.organization_id,
        entityId: segmentId,
        operationType: "segment.voice",
        payload: {
          walkthroughId: walkthrough.id,
          kind: "voice",
          relativePath,
          durationMs: input.durationMs,
        },
        dependencyIds: [walkthrough.id],
      });
    });
  } catch {
    deleteCommittedFile(relativePath);
    throw new Error(savedMessage);
  }
}

export async function savePhoto(walkthroughId: string, cacheUri: string): Promise<void> {
  const relativePath = await commitRelativeFile(walkthroughId, cacheUri, "jpg");
  try {
    const db = getDatabase();
    const walkthrough = requireWalkthrough(db, walkthroughId);
    db.withTransactionSync(() => {
      insertEntry(db, { walkthrough, type: "photo", relativePath });
    });
  } catch {
    deleteCommittedFile(relativePath);
    throw new Error(savedMessage);
  }
}

export function saveNote(walkthroughId: string, text: string): void {
  const body = text.trim();
  if (!body) {
    throw new Error("Enter a note.");
  }
  const db = getDatabase();
  const walkthrough = requireWalkthrough(db, walkthroughId);
  db.withTransactionSync(() => {
    insertEntry(db, { walkthrough, type: "note", text: body });
  });
}

export function saveMeasurement(walkthroughId: string, value: string, unit: string): void {
  const measurement = value.trim();
  if (!measurementAccepted(measurement) || !isMeasurementUnit(unit)) {
    throw new Error("Enter a decimal such as 12 or 12.5, and choose a unit.");
  }
  const db = getDatabase();
  const walkthrough = requireWalkthrough(db, walkthroughId);
  db.withTransactionSync(() => {
    insertEntry(db, { walkthrough, type: "measurement", measurement, unit });
  });
}

export function saveRoom(walkthroughId: string, areaId: string, label: string): void {
  const name = label.trim();
  if (!name) {
    throw new Error("Enter a room name.");
  }
  const db = getDatabase();
  const walkthrough = requireWalkthrough(db, walkthroughId);
  const area = db.getFirstSync<{ origin: string }>(
    "SELECT origin FROM area_cache WHERE area_id = ?",
    [areaId],
  );
  const dependencyIds = [walkthrough.id];
  if (area?.origin === "local") {
    dependencyIds.push(areaId);
  }
  db.withTransactionSync(() => {
    db.runSync(
      "UPDATE walkthroughs SET active_area_id = ?, active_area_name = ? WHERE id = ?",
      [areaId, name, walkthrough.id],
    );
    insertEntry(db, { walkthrough, type: "room", areaId, text: name, dependencyIds });
  });
}
