import type { AppRouter } from "@scopesnap/api";
import type { SyncPush } from "@scopesnap/validators";
import type { CreateTRPCClient } from "@trpc/client";
import { TRPCClientError } from "@trpc/client";
import { File, Paths, UploadType } from "expo-file-system";
import { createId } from "@scopesnap/domain";
import { isMeasurementUnit } from "./decisions";
import {
  acknowledgeEvidenceRemovals,
  hasPendingEvidenceRemovals,
  pendingEvidenceRemovals,
  purgeAcknowledgedEvidence,
  type EvidenceItem,
} from "./evidence-removal";
import { captureFile } from "./files";
import { getDatabase } from "./database";
import { countOutbox, saveSession, visitUploadsRemaining } from "./repository";
import {
  maxSyncAttempts,
  nextAttemptDelayMs,
  selectReadyOperations,
  type SyncCandidate,
} from "./sync-plan";

export const storageNotConfiguredMessage = "Object storage is not configured.";
export const processingNotConfiguredMessage = "Media processing is not configured.";
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000";

type Client = CreateTRPCClient<AppRouter>;

type OutboxRow = {
  id: string;
  organization_id: string;
  entity_id: string;
  operation_type: string;
  payload: string;
  dependency_ids: string;
  idempotency_key: string;
  created_at: string;
  attempt_count: number;
  status: string;
  last_error: string | null;
  next_attempt_at: string | null;
  metadata_ready: number;
  upload_id: string | null;
  asset_id: string | null;
};

type Pause = "auth" | "config" | "offline";

let running = false;
let authPaused = false;

// Returning from the system picker can trigger foreground sync. Don't let the
// one-shot completion signal race a selection or the copies in a batch.
const reservedVisits = new Set<string>();

export function reserveVisit(walkthroughId: string) {
  if (reservedVisits.has(walkthroughId)) return null;
  reservedVisits.add(walkthroughId);
  return () => reservedVisits.delete(walkthroughId);
}

function payloadObject(payload: string): {
  segmentId?: string | null;
  areaId?: string | null;
} {
  try {
    const parsed = JSON.parse(payload) as { segmentId?: string | null; areaId?: string | null };
    return parsed;
  } catch {
    return {};
  }
}

function candidates(organizationId: string): SyncCandidate[] {
  const db = getDatabase();
  const rows = db.getAllSync<OutboxRow>(
    `SELECT id, organization_id, entity_id, operation_type, payload, dependency_ids, idempotency_key,
            created_at, attempt_count, status, last_error, next_attempt_at, metadata_ready, upload_id, asset_id
     FROM outbox WHERE organization_id = ?`,
    [organizationId],
  );
  const held = new Set(db.getAllSync<{ id: string }>(
    `WITH drafts AS (
       SELECT id, project_id, evidence_draft FROM walkthroughs
       WHERE organization_id = ? AND evidence_draft IS NOT NULL
     ),
     removed AS (SELECT entity_id FROM evidence_removals WHERE organization_id = ?)
     SELECT id FROM drafts
     UNION SELECT project_id FROM drafts WHERE evidence_draft = 'new_project'
     UNION SELECT id FROM segments WHERE walkthrough_id IN (SELECT id FROM drafts)
     UNION SELECT id FROM entries WHERE walkthrough_id IN (SELECT id FROM drafts)
       OR segment_id IN (SELECT entity_id FROM removed)
     UNION SELECT entity_id FROM removed`, [organizationId, organizationId],
  ).map(({ id }) => id));
  return rows.map((row) => {
    const payload = payloadObject(row.payload);
    let segmentId = payload.segmentId ?? null;
    let areaId = payload.areaId ?? null;
    if (row.operation_type.startsWith("entry.")) {
      const entry = getDatabase().getFirstSync<{ segment_id: string | null; area_id: string | null }>(
        "SELECT segment_id, area_id FROM entries WHERE id = ?",
        [row.entity_id],
      );
      segmentId = entry?.segment_id ?? segmentId;
      areaId = entry?.area_id ?? areaId;
    }
    let dependencyIds: string[] = [];
    try {
      const parsed = JSON.parse(row.dependency_ids) as unknown;
      if (Array.isArray(parsed)) {
        dependencyIds = parsed.filter((item): item is string => typeof item === "string");
      }
    } catch {
      dependencyIds = [];
    }
    return {
      id: row.id,
      organizationId: row.organization_id,
      entityId: row.entity_id,
      operationType: row.operation_type,
      dependencyIds,
      segmentId,
      areaId: row.operation_type === "entry.room" ? areaId : null,
      status: held.has(row.entity_id) ? "requires_attention" : row.status,
      createdAt: row.created_at,
      metadataReady: row.metadata_ready === 1,
      attemptCount: row.attempt_count,
      nextAttemptAt: row.next_attempt_at,
    };
  });
}

async function syncEvidenceRemovals(client: Client, organizationId: string, isCurrentCompany: () => boolean) {
  purgeAcknowledgedEvidence(organizationId);
  const visits = new Map<string, EvidenceItem[]>();
  for (const row of pendingEvidenceRemovals(organizationId)) {
    const items = visits.get(row.walkthrough_id) ?? [];
    items.push({ id: row.entity_id, kind: row.kind });
    visits.set(row.walkthrough_id, items);
  }
  let issue: string | undefined;
  for (const [walkthroughId, items] of visits) {
    try {
      for (let offset = 0; offset < items.length; offset += 50) {
        if (!isCurrentCompany()) return issue;
        const batch = items.slice(offset, offset + 50);
        for (const item of batch) {
          const row = getDatabase().getFirstSync<OutboxRow>(
            `SELECT * FROM outbox WHERE organization_id = ? AND entity_id = ?
             AND operation_type = ? AND metadata_ready = 0
             AND status NOT IN ('uploaded', 'processing', 'synchronized')`,
            [organizationId, item.id, item.kind === "video" ? "segment.video" : "entry.photo"],
          );
          // A metadata request may have reached the server without an acknowledgment.
          // Replay the metadata only, never the bytes of removed evidence.
          if (row && isCurrentCompany()) {
            const push = buildPush(row);
            if (push) await client.sync.push.mutate(push);
          }
        }
        if (!isCurrentCompany()) return issue;
        const result = await client.walkthroughs.removeEvidence.mutate({ walkthroughId, items: batch });
        if (!isCurrentCompany()) return issue;
        acknowledgeEvidenceRemovals(walkthroughId, batch, result.evidenceRevision);
      }
    } catch (error) {
      if (failureKind(error) === "auth") throw error;
      issue ??= error instanceof TRPCClientError && error.data?.code === "FORBIDDEN"
        ? "Your company role can’t sync that removal."
        : "Evidence removal couldn’t sync yet. The local copies are kept until confirmation.";
    }
  }
  return issue;
}

async function syncEvidenceRevisionSubmissions(client: Client, organizationId: string, isCurrentCompany: () => boolean) {
  const db = getDatabase();
  const visits = db.getAllSync<{ id: string; evidence_revision: number; processed_evidence_revision: number }>(
    `SELECT id, evidence_revision, processed_evidence_revision FROM walkthroughs
     WHERE organization_id = ? AND revision_submit_requested = 1`, [organizationId],
  );
  for (const visit of visits) {
    if (!isCurrentCompany()) return;
    if (hasPendingEvidenceRemovals(visit.id) || visitUploadsRemaining(visit.id) !== 0) continue;
    if (visit.evidence_revision > visit.processed_evidence_revision) {
      try {
        const result = await client.walkthroughs.submitEvidenceRevision.mutate({
          walkthroughId: visit.id, expectedRevision: visit.evidence_revision,
        });
        if (result.state === "not_configured") return processingNotConfiguredMessage;
      } catch (error) {
        if (!(error instanceof TRPCClientError) || error.data?.code !== "CONFLICT") throw error;
        if (!isCurrentCompany()) return;
        const project = db.getFirstSync<{ project_id: string }>(
          "SELECT project_id FROM walkthroughs WHERE id = ? AND organization_id = ?",
          [visit.id, organizationId],
        );
        if (project) {
          const { hydrateProjectEvidence } = await import("./hydrate-gallery");
          await hydrateProjectEvidence(client, project.project_id, isCurrentCompany);
        }
        // The user submitted a specific set of evidence. A newer revision
        // requires a fresh tap so it isn't silently accepted as the old one.
        db.runSync("UPDATE walkthroughs SET revision_submit_requested = 0 WHERE id = ? AND organization_id = ?", [
          visit.id, organizationId,
        ]);
        return "Evidence changed on another device. Review it before submitting again.";
      }
    }
    if (!isCurrentCompany()) return;
    db.runSync("UPDATE walkthroughs SET revision_submit_requested = 0 WHERE id = ? AND evidence_revision = ?", [
      visit.id, visit.evidence_revision,
    ]);
  }
}

function failureKind(error: unknown): Pause | "retry" {
  if (error instanceof TRPCClientError) {
    if (error.data?.code === "UNAUTHORIZED") {
      return "auth";
    }
    if (error.message === storageNotConfiguredMessage) {
      return "config";
    }
  }
  if (error instanceof Error && error.message === storageNotConfiguredMessage) {
    return "config";
  }
  return "retry";
}

function scheduleRetry(row: OutboxRow, message: string): void {
  const attemptCount = row.attempt_count + 1;
  if (attemptCount >= maxSyncAttempts) {
    getDatabase().runSync(
      `UPDATE outbox
       SET status = 'requires_attention', attempt_count = ?, last_error = ?, next_attempt_at = NULL
       WHERE id = ?`,
      [attemptCount, message, row.id],
    );
    return;
  }
  const next = new Date(Date.now() + nextAttemptDelayMs(attemptCount, Math.random())).toISOString();
  getDatabase().runSync(
    `UPDATE outbox
     SET status = 'pending', attempt_count = ?, last_error = ?, next_attempt_at = ?
     WHERE id = ?`,
    [attemptCount, message, next, row.id],
  );
}

function pauseRow(row: OutboxRow, message: string): void {
  const next = new Date(Date.now() + 60_000).toISOString();
  getDatabase().runSync(
    `UPDATE outbox SET status = 'pending', last_error = ?, next_attempt_at = ? WHERE id = ?`,
    [message, next, row.id],
  );
}

function markMissing(row: OutboxRow): void {
  getDatabase().runSync(
    `UPDATE outbox
     SET status = 'requires_attention', last_error = ?, next_attempt_at = NULL
     WHERE id = ?`,
    ["The local record is missing.", row.id],
  );
}

function buildPush(row: OutboxRow): SyncPush | null {
  const db = getDatabase();
  const identity = { idempotencyKey: row.idempotency_key, entityId: row.entity_id };

  if (row.operation_type === "project.draft") {
    try {
      const draft = JSON.parse(row.payload) as {
        customerId?: unknown;
        propertyId?: unknown;
        name?: unknown;
        line1?: unknown;
        city?: unknown;
        region?: unknown;
        postalCode?: unknown;
      };
      if (
        typeof draft.customerId !== "string" ||
        typeof draft.propertyId !== "string" ||
        typeof draft.name !== "string"
      ) {
        return null;
      }
      return {
        operationType: "project.draft",
        ...identity,
        customerId: draft.customerId,
        propertyId: draft.propertyId,
        name: draft.name,
        ...(typeof draft.line1 === "string" ? { line1: draft.line1 } : {}),
        ...(typeof draft.city === "string" ? { city: draft.city } : {}),
        ...(typeof draft.region === "string" ? { region: draft.region } : {}),
        ...(typeof draft.postalCode === "string" ? { postalCode: draft.postalCode } : {}),
      };
    } catch {
      return null;
    }
  }

  if (row.operation_type === "property.address") {
    try {
      const address = JSON.parse(row.payload) as {
        projectId?: unknown;
        name?: unknown;
        line1?: unknown;
        city?: unknown;
        region?: unknown;
        postalCode?: unknown;
      };
      if (
        typeof address.projectId !== "string" ||
        typeof address.name !== "string" ||
        typeof address.line1 !== "string" ||
        typeof address.city !== "string" ||
        typeof address.region !== "string" ||
        typeof address.postalCode !== "string"
      ) {
        return null;
      }
      return {
        operationType: "property.address",
        ...identity,
        projectId: address.projectId,
        name: address.name,
        line1: address.line1,
        city: address.city,
        region: address.region,
        postalCode: address.postalCode,
      };
    } catch {
      return null;
    }
  }

  if (row.operation_type === "area.local") {
    const area = db.getFirstSync<{ project_id: string; name: string }>(
      "SELECT project_id, name FROM area_cache WHERE area_id = ?",
      [row.entity_id],
    );
    if (!area) {
      return null;
    }
    return { operationType: "area.local", ...identity, projectId: area.project_id, name: area.name };
  }

  if (row.operation_type === "walkthrough.start" || row.operation_type === "walkthrough.review") {
    const walkthrough = db.getFirstSync<{
      project_id: string;
      started_at: string;
      ended_at: string | null;
      interrupted: number;
    }>(
      "SELECT project_id, started_at, ended_at, interrupted FROM walkthroughs WHERE id = ?",
      [row.entity_id],
    );
    if (!walkthrough) {
      return null;
    }
    if (row.operation_type === "walkthrough.start") {
      return {
        operationType: "walkthrough.start",
        ...identity,
        projectId: walkthrough.project_id,
        startedAt: walkthrough.started_at,
      };
    }
    return {
      operationType: "walkthrough.review",
      ...identity,
      endedAt: walkthrough.ended_at ?? new Date().toISOString(),
      interrupted: walkthrough.interrupted === 1,
    };
  }

  if (row.operation_type === "segment.video" || row.operation_type === "segment.voice") {
    const segment = db.getFirstSync<{
      walkthrough_id: string;
      duration_ms: number | null;
      started_at: string;
    }>(
      "SELECT walkthrough_id, duration_ms, started_at FROM segments WHERE id = ?",
      [row.entity_id],
    );
    if (!segment) {
      return null;
    }
    if (row.operation_type === "segment.video") {
      return {
        operationType: "segment.video",
        ...identity,
        walkthroughId: segment.walkthrough_id,
        durationMs: segment.duration_ms,
        startedAt: segment.started_at,
      };
    }
    return {
      operationType: "segment.voice",
      ...identity,
      walkthroughId: segment.walkthrough_id,
      durationMs: segment.duration_ms,
      startedAt: segment.started_at,
    };
  }

  const entry = db.getFirstSync<{
    walkthrough_id: string;
    segment_id: string | null;
    offset_ms: number | null;
    area_id: string | null;
    text: string | null;
    measurement: string | null;
    unit: string | null;
    created_at: string;
    version: number | null;
  }>(
    `SELECT walkthrough_id, segment_id, offset_ms, area_id, text, measurement, unit, created_at, version
     FROM entries WHERE id = ?`,
    [row.entity_id],
  );
  if (!entry) {
    return null;
  }
  if (row.operation_type === "entry.note") {
    if (!entry.text) {
      return null;
    }
    return {
      operationType: "entry.note",
      ...identity,
      walkthroughId: entry.walkthrough_id,
      areaId: entry.area_id,
      text: entry.text,
      version: entry.version ?? 1,
      createdAt: entry.created_at,
    };
  }
  if (row.operation_type === "entry.measurement") {
    if (!entry.measurement || !entry.unit || !isMeasurementUnit(entry.unit)) {
      return null;
    }
    return {
      operationType: "entry.measurement",
      ...identity,
      walkthroughId: entry.walkthrough_id,
      areaId: entry.area_id,
      quantity: entry.measurement,
      unit: entry.unit,
      version: entry.version ?? 1,
      createdAt: entry.created_at,
    };
  }
  if (row.operation_type === "entry.room") {
    if (!entry.area_id || !entry.text) {
      return null;
    }
    return {
      operationType: "entry.room",
      ...identity,
      walkthroughId: entry.walkthrough_id,
      areaId: entry.area_id,
      label: entry.text,
      createdAt: entry.created_at,
    };
  }
  if (row.operation_type === "entry.bookmark") {
    if (!entry.segment_id || entry.offset_ms === null) {
      return null;
    }
    return {
      operationType: "entry.bookmark",
      ...identity,
      walkthroughId: entry.walkthrough_id,
      segmentId: entry.segment_id,
      offsetMs: entry.offset_ms,
      createdAt: entry.created_at,
    };
  }
  if (row.operation_type === "entry.photo") {
    return {
      operationType: "entry.photo",
      ...identity,
      walkthroughId: entry.walkthrough_id,
      areaId: entry.area_id,
      createdAt: entry.created_at,
    };
  }
  return null;
}

function needsBytes(operationType: string): boolean {
  return (
    operationType === "segment.video" ||
    operationType === "segment.voice" ||
    operationType === "entry.photo"
  );
}

function headerValue(headers: Record<string, string>, name: string): string | undefined {
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name);
  return found?.[1];
}

async function putPart(source: File, start: number, end: number, url: string): Promise<string> {
  const handle = source.open();
  const part = new File(Paths.cache, `scopesnap-part-${createId()}`);
  try {
    handle.offset = start;
    const bytes = await handle.readBytes(end - start);
    part.create();
    part.write(bytes);
    const result = await part.upload(url, {
      httpMethod: "PUT",
      uploadType: UploadType.BINARY_CONTENT,
    });
    if (result.status < 200 || result.status >= 300) {
      throw new Error("The upload did not finish.");
    }
    const etag = headerValue(result.headers, "etag");
    if (!etag) {
      throw new Error("The upload did not finish.");
    }
    return etag;
  } finally {
    handle.close();
    if (part.exists) {
      part.delete();
    }
  }
}

async function uploadBytes(
  client: Client,
  getToken: () => Promise<string | null>,
  row: OutboxRow,
): Promise<Pause | "done" | "retry"> {
  const db = getDatabase();
  const media = mediaSource(row);
  if (!media) {
    markMissing(row);
    return "done";
  }
  const file = captureFile(media.relativePath);
  if (!file.exists || file.size < 1) {
    scheduleRetry(row, "The capture file is not on this phone.");
    return "retry";
  }
  db.runSync(
    media.table === "segments"
      ? "UPDATE segments SET byte_size = ?, content_type = ? WHERE id = ?"
      : "UPDATE entries SET byte_size = ?, content_type = ? WHERE id = ?",
    [file.size, media.contentType, row.entity_id],
  );

  const target = await client.media.createUpload.mutate({
    idempotencyKey: `upload:${row.entity_id}`,
    walkthroughId: media.walkthroughId,
    segmentId: media.segmentId,
    captureEntryId: media.captureEntryId,
    kind: media.kind,
    contentType: media.contentType,
    byteSize: file.size,
  });
  db.runSync("UPDATE outbox SET upload_id = ?, asset_id = ? WHERE id = ?", [
    target.uploadId,
    target.assetId,
    row.id,
  ]);
  if (target.status === "completed" && target.assetId) {
    const status = target.processing === "queued" ? "processing" : "uploaded";
    const lastError = target.processing === "not_configured" ? processingNotConfiguredMessage : null;
    db.runSync("UPDATE outbox SET status = ?, asset_id = ?, last_error = ? WHERE id = ?", [
      status,
      target.assetId,
      lastError,
      row.id,
    ]);
    return "done";
  }

  const parts: { partNumber: number; etag: string }[] = [];
  for (const part of target.parts) {
    const start = (part.partNumber - 1) * target.partSize;
    const end = Math.min(start + target.partSize, file.size);
    parts.push({ partNumber: part.partNumber, etag: await putPart(file, start, end, part.url) });
  }
  const token = await getToken();
  if (!token) {
    return "auth";
  }
  const response = await fetch(`${apiUrl}/api/media/uploads/${target.uploadId}/complete`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ parts }),
  });
  const body = (await response.json()) as { assetId?: string; processing?: string; error?: string };
  if (response.status === 401) {
    return "auth";
  }
  if (!response.ok) {
    if (body.error === storageNotConfiguredMessage) {
      throw new Error(storageNotConfiguredMessage);
    }
    throw new Error(body.error ?? "The upload did not finish.");
  }
  const status = body.processing === "queued" ? "processing" : "uploaded";
  const lastError = body.processing === "not_configured" ? processingNotConfiguredMessage : null;
  db.runSync("UPDATE outbox SET status = ?, asset_id = ?, last_error = ? WHERE id = ?", [
    status,
    body.assetId ?? target.assetId,
    lastError,
    row.id,
  ]);
  return "done";
}

function mediaSource(row: OutboxRow): {
  relativePath: string;
  walkthroughId: string;
  segmentId: string | null;
  captureEntryId: string | null;
  kind: "video" | "voice" | "photo";
  contentType: "video/mp4" | "audio/mp4" | "image/jpeg";
  table: "segments" | "entries";
} | null {
  const db = getDatabase();
  if (row.operation_type === "segment.video" || row.operation_type === "segment.voice") {
    const segment = db.getFirstSync<{ relative_path: string; walkthrough_id: string }>(
      "SELECT relative_path, walkthrough_id FROM segments WHERE id = ?",
      [row.entity_id],
    );
    if (!segment) {
      return null;
    }
    const video = row.operation_type === "segment.video";
    return {
      relativePath: segment.relative_path,
      walkthroughId: segment.walkthrough_id,
      segmentId: row.entity_id,
      captureEntryId: null,
      kind: video ? "video" : "voice",
      contentType: video ? "video/mp4" : "audio/mp4",
      table: "segments",
    };
  }
  if (row.operation_type === "entry.photo") {
    const entry = db.getFirstSync<{ relative_path: string | null; walkthrough_id: string }>(
      "SELECT relative_path, walkthrough_id FROM entries WHERE id = ?",
      [row.entity_id],
    );
    if (!entry?.relative_path) {
      return null;
    }
    return {
      relativePath: entry.relative_path,
      walkthroughId: entry.walkthrough_id,
      segmentId: null,
      captureEntryId: row.entity_id,
      kind: "photo",
      contentType: "image/jpeg",
      table: "entries",
    };
  }
  return null;
}

async function pollProcessing(client: Client, row: OutboxRow): Promise<void> {
  if (!row.asset_id) {
    getDatabase().runSync(
      "UPDATE outbox SET status = 'uploaded', last_error = ? WHERE id = ?",
      [processingNotConfiguredMessage, row.id],
    );
    return;
  }
  const snapshot = await client.media.processing.query({ id: row.asset_id });
  if (snapshot.state === "ready") {
    getDatabase().runSync(
      "UPDATE outbox SET status = 'synchronized', last_error = NULL, next_attempt_at = NULL WHERE id = ?",
      [row.id],
    );
    return;
  }
  if (snapshot.state === "failed") {
    await client.media.retryProcessing.mutate({ id: row.asset_id });
    scheduleRetry(row, "Preparing media failed.");
    return;
  }
  if (snapshot.state === "not_configured") {
    getDatabase().runSync(
      "UPDATE outbox SET status = 'uploaded', last_error = ? WHERE id = ?",
      [processingNotConfiguredMessage, row.id],
    );
    return;
  }
  getDatabase().runSync("UPDATE outbox SET status = 'processing', last_error = NULL WHERE id = ?", [row.id]);
}

async function processRow(
  client: Client,
  getToken: () => Promise<string | null>,
  row: OutboxRow,
): Promise<Pause | "continue"> {
  const db = getDatabase();
  db.runSync("UPDATE outbox SET status = 'synchronizing' WHERE id = ? AND status NOT IN ('uploaded', 'processing')", [
    row.id,
  ]);
  const current = db.getFirstSync<OutboxRow>(
    `SELECT id, organization_id, entity_id, operation_type, payload, dependency_ids, idempotency_key,
            created_at, attempt_count, status, last_error, next_attempt_at, metadata_ready, upload_id, asset_id
     FROM outbox WHERE id = ?`,
    [row.id],
  );
  if (!current) {
    return "continue";
  }

  try {
    if (current.metadata_ready !== 1 && current.status !== "uploaded" && current.status !== "processing") {
      const push = buildPush(current);
      if (!push) {
        markMissing(current);
        return "continue";
      }
      await client.sync.push.mutate(push);
      const byteOperation = needsBytes(current.operation_type);
      db.runSync("UPDATE outbox SET metadata_ready = 1, status = ? WHERE id = ?", [
        byteOperation ? "synchronizing" : "synchronized",
        current.id,
      ]);
      if (!byteOperation) {
        return "continue";
      }
      current.metadata_ready = 1;
    }

    if (needsBytes(current.operation_type) && current.status !== "uploaded" && current.status !== "processing") {
      const uploaded = await uploadBytes(client, getToken, current);
      if (uploaded === "auth") {
        authPaused = true;
        pauseRow(current, "Sign in again to sync. Files stay on this phone.");
        return "auth";
      }
      if (uploaded === "config") {
        pauseRow(current, storageNotConfiguredMessage);
        return "config";
      }
      if (uploaded === "offline") {
        return "offline";
      }
      return "continue";
    }

    if (current.status === "uploaded" || current.status === "processing" || current.asset_id) {
      await pollProcessing(client, current);
    }
    return "continue";
  } catch (error) {
    const kind = failureKind(error);
    if (kind === "auth") {
      authPaused = true;
      pauseRow(current, "Sign in again to sync. Files stay on this phone.");
      return "auth";
    }
    if (kind === "config") {
      pauseRow(current, storageNotConfiguredMessage);
      return "config";
    }
    const message = error instanceof Error ? error.message : "The sync did not finish.";
    scheduleRetry(current, message);
    return "continue";
  }
}

/**
 * Tells the server a finished visit has nothing left to upload. The server then starts the
 * pipeline once media is processed. Safe to call again: the server keeps the first completion time.
 */
export async function markVisitUploadsComplete(
  client: Client,
  walkthroughId: string,
): Promise<void> {
  if (visitUploadsRemaining(walkthroughId) > 0) {
    return;
  }
  const db = getDatabase();
  const visit = db.getFirstSync<{ status: string }>(
    "SELECT status FROM walkthroughs WHERE id = ?",
    [walkthroughId],
  );
  if (!visit || visit.status !== "review") {
    return;
  }
  if (hasPendingEvidenceRemovals(walkthroughId)) return;
  const release = reserveVisit(walkthroughId);
  if (!release) return;
  try {
    await client.walkthroughs.uploadsComplete.mutate({ id: walkthroughId });
    db.runSync("UPDATE walkthroughs SET uploads_marked = 1 WHERE id = ?", [walkthroughId]);
  } catch (error) {
    if (failureKind(error) === "auth") {
      throw error;
    }
    // Any other failure leaves uploads_marked at 0, so the next sync tries again.
  } finally {
    release();
  }
}

/**
 * Tells the server when a finished visit has nothing left to upload. The server then starts the
 * pipeline once media is processed. A failure is retried on the next sync.
 */
async function markUploadsComplete(client: Client, organizationId: string): Promise<void> {
  const visits = getDatabase().getAllSync<{ id: string }>(
    "SELECT id FROM walkthroughs WHERE organization_id = ? AND status = 'review' AND uploads_marked = 0",
    [organizationId],
  );
  for (const visit of visits) {
    await markVisitUploadsComplete(client, visit.id);
  }
}

export async function runSync(input: {
  client: Client;
  getToken: () => Promise<string | null>;
  clerkOrganizationId: string;
  isCurrentCompany: () => boolean;
  manual: boolean;
}): Promise<string> {
  if (running) {
    return "Sync is already running.";
  }
  if (authPaused && !input.manual) {
    return "Sign in again to sync. Files stay on this phone.";
  }
  running = true;
  authPaused = false;
  try {
    const Network = await import("expo-network");
    const network = await Network.getNetworkStateAsync();
    if (network.isConnected !== true || network.isInternetReachable === false) {
      return "Offline. Files stay on this phone.";
    }

    const workspace = await input.client.workspace.current.query();
    if (!input.isCurrentCompany()) return "Company changed. Files stay on this phone.";
    saveSession({
      organizationId: workspace.organizationId,
      clerkOrganizationId: input.clerkOrganizationId,
      role: workspace.role,
    });

    const removalMessage = await syncEvidenceRemovals(input.client, workspace.organizationId, input.isCurrentCompany);
    const seen = new Set<string>();
    for (let step = 0; step < 100; step += 1) {
      if (!input.isCurrentCompany()) return "Company changed. Files stay on this phone.";
      const ready = selectReadyOperations(
        candidates(workspace.organizationId),
        workspace.organizationId,
        new Date().toISOString(),
      ).filter((row) => !seen.has(row.id));
      const next = ready[0];
      if (!next) {
        break;
      }
      if (next.status === "uploaded" || next.status === "processing") {
        seen.add(next.id);
      }
      const row = getDatabase().getFirstSync<OutboxRow>(
        `SELECT id, organization_id, entity_id, operation_type, payload, dependency_ids, idempotency_key,
                created_at, attempt_count, status, last_error, next_attempt_at, metadata_ready, upload_id, asset_id
         FROM outbox WHERE id = ?`,
        [next.id],
      );
      if (!row) {
        seen.add(next.id);
        continue;
      }
      const outcome = await processRow(input.client, input.getToken, row);
      if (outcome === "auth") {
        return "Sign in again to sync. Files stay on this phone.";
      }
      if (outcome === "config") {
        return storageNotConfiguredMessage;
      }
      if (outcome === "offline") {
        return "Offline. Files stay on this phone.";
      }
      if (row.status === "uploaded" || row.status === "processing") {
        seen.add(row.id);
      }
    }

    if (!input.isCurrentCompany()) return "Company changed. Files stay on this phone.";
    await markUploadsComplete(input.client, workspace.organizationId);
    const revisionMessage = await syncEvidenceRevisionSubmissions(input.client, workspace.organizationId, input.isCurrentCompany);
    const evidenceMessage = revisionMessage ?? removalMessage;
    if (evidenceMessage) return evidenceMessage;

    const counts = countOutbox(workspace.organizationId);
    if (counts.attention > 0) {
      return `${counts.attention} items need attention. Files stay on this phone.`;
    }
    if (counts.waiting > 0) {
      return `${counts.waiting} items are still syncing. The OS can stop an upload after you leave.`;
    }
    return "Synced. Files stay on this phone until you clear storage.";
  } catch (error) {
    if (failureKind(error) === "auth") {
      authPaused = true;
      return "Sign in again to sync. Files stay on this phone.";
    }
    if (error instanceof TRPCClientError && error.data?.code === "PRECONDITION_FAILED") {
      return error.message;
    }
    return "The sync did not finish. Files stay on this phone.";
  } finally {
    running = false;
  }
}
