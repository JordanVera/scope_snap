import { getDatabase } from "./database";
import { deleteCommittedFile } from "./files";
import { getWalkthrough } from "./repository";

export type EvidenceItem = { id: string; kind: "photo" | "video" };
type Db = ReturnType<typeof getDatabase>;
type Removal = {
  entity_id: string;
  walkthrough_id: string;
  kind: EvidenceItem["kind"];
  relative_path: string | null;
};

function mediaPath(db: Db, walkthroughId: string, item: EvidenceItem) {
  const sql = item.kind === "video"
    ? "SELECT relative_path FROM segments WHERE walkthrough_id = ? AND id = ? AND kind = 'video'"
    : "SELECT relative_path FROM entries WHERE walkthrough_id = ? AND id = ? AND type = 'photo'";
  return db.getFirstSync<{ relative_path: string | null }>(sql, [walkthroughId, item.id]);
}

function cancelCreates(db: Db, organizationId: string, walkthroughId: string, item: EvidenceItem) {
  if (item.kind === "video") {
    db.runSync(
      `DELETE FROM outbox WHERE organization_id = ? AND operation_type = 'entry.bookmark'
       AND entity_id IN (SELECT id FROM entries WHERE walkthrough_id = ? AND segment_id = ? AND type = 'bookmark')`,
      [organizationId, walkthroughId, item.id],
    );
    db.runSync("DELETE FROM entries WHERE walkthrough_id = ? AND segment_id = ? AND type = 'bookmark'", [walkthroughId, item.id]);
    db.runSync("DELETE FROM segments WHERE walkthrough_id = ? AND id = ? AND kind = 'video'", [walkthroughId, item.id]);
  } else {
    db.runSync("DELETE FROM entries WHERE walkthrough_id = ? AND id = ? AND type = 'photo'", [walkthroughId, item.id]);
  }
  db.runSync("DELETE FROM outbox WHERE organization_id = ? AND entity_id = ? AND operation_type = ?", [
    organizationId, item.id, item.kind === "video" ? "segment.video" : "entry.photo",
  ]);
}

function queueRemoval(walkthroughId: string, items: readonly EvidenceItem[], submitted: boolean) {
  const visit = getWalkthrough(walkthroughId);
  if (!visit?.canRecord || (visit.uploadsMarked && !visit.canEditEstimate) || (submitted && !visit.canEditEstimate)) {
    throw new Error("You do not have permission to delete this evidence.");
  }
  const db = getDatabase();
  const owner = db.getFirstSync<{ organization_id: string }>(
    "SELECT organization_id FROM walkthroughs WHERE id = ?", [walkthroughId],
  );
  if (!owner) throw new Error("Walkthrough unavailable.");
  db.withTransactionSync(() => {
    for (const item of items) {
      const file = mediaPath(db, walkthroughId, item);
      if (!file) continue;
      const create = db.getFirstSync<{ local_only: number }>(
        `SELECT (status = 'local_only' AND metadata_ready = 0 AND attempt_count = 0 AND upload_id IS NULL) AS local_only
         FROM outbox WHERE organization_id = ? AND entity_id = ?
          AND operation_type = ?`,
        [owner.organization_id, item.id, item.kind === "video" ? "segment.video" : "entry.photo"],
      );
      // Only a new outbox entry (never attempted) can be discarded without a
      // server acknowledgment. A lost upload response is not proof of no upload.
      const localOnly = !submitted && !visit.uploadsMarked && create?.local_only === 1;
      db.runSync(
        `INSERT OR IGNORE INTO evidence_removals
         (walkthrough_id, entity_id, organization_id, kind, acknowledged, relative_path)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [walkthroughId, item.id, owner.organization_id, item.kind, localOnly ? 1 : 0, file.relative_path],
      );
      if (localOnly) cancelCreates(db, owner.organization_id, walkthroughId, item);
    }
  });
  purgeAcknowledgedEvidence(owner.organization_id);
}

export function removeDraftEvidence(walkthroughId: string, items: readonly EvidenceItem[]) {
  queueRemoval(walkthroughId, items, false);
}

export function queueSubmittedEvidenceRemoval(walkthroughId: string, items: readonly EvidenceItem[]) {
  queueRemoval(walkthroughId, items, true);
}

export function pendingEvidenceRemovals(organizationId: string) {
  return getDatabase().getAllSync<Removal>(
    `SELECT walkthrough_id, entity_id, kind, relative_path FROM evidence_removals
     WHERE organization_id = ? AND acknowledged = 0 ORDER BY walkthrough_id, entity_id`,
    [organizationId],
  );
}

export function hasPendingEvidenceRemovals(walkthroughId: string): boolean {
  return Boolean(getDatabase().getFirstSync(
    "SELECT 1 FROM evidence_removals WHERE walkthrough_id = ? AND acknowledged = 0 LIMIT 1", [walkthroughId],
  ));
}

export function isRemovedEvidence(walkthroughId: string, entityId: string): boolean {
  return Boolean(getDatabase().getFirstSync(
    "SELECT 1 FROM evidence_removals WHERE walkthrough_id = ? AND entity_id = ?", [walkthroughId, entityId],
  ));
}

export function isAcknowledgedEvidenceRemoval(walkthroughId: string, entityId: string): boolean {
  return Boolean(getDatabase().getFirstSync(
    "SELECT 1 FROM evidence_removals WHERE walkthrough_id = ? AND entity_id = ? AND acknowledged = 1",
    [walkthroughId, entityId],
  ));
}

/** Reconcile explicit server tombstones, never infer deletions from a gallery page or missing URL. */
export function acknowledgeEvidenceRemovals(
  walkthroughId: string,
  items: readonly EvidenceItem[],
  evidenceRevision: number,
  processedEvidenceRevision?: number,
) {
  const db = getDatabase();
  const owner = db.getFirstSync<{ organization_id: string }>(
    `SELECT organization_id FROM walkthroughs WHERE id = ?
     AND organization_id = (SELECT organization_id FROM session_cache WHERE id = 1)`,
    [walkthroughId],
  );
  if (!owner) return;
  db.withTransactionSync(() => {
    for (const item of items) {
      const file = mediaPath(db, walkthroughId, item);
      db.runSync(
        `INSERT INTO evidence_removals (walkthrough_id, entity_id, organization_id, kind, acknowledged, relative_path)
         VALUES (?, ?, ?, ?, 1, ?)
         ON CONFLICT(walkthrough_id, entity_id) DO UPDATE SET acknowledged = 1,
         relative_path = COALESCE(evidence_removals.relative_path, excluded.relative_path)`,
        [walkthroughId, item.id, owner.organization_id, item.kind,
          file?.relative_path ?? `walkthroughs/${walkthroughId}/${item.id}.${item.kind === "video" ? "mp4" : "jpg"}`],
      );
      cancelCreates(db, owner.organization_id, walkthroughId, item);
    }
    db.runSync(
      `UPDATE walkthroughs SET evidence_revision = MAX(evidence_revision, ?),
       processed_evidence_revision = MAX(processed_evidence_revision, ?) WHERE id = ?`,
      [evidenceRevision, processedEvidenceRevision ?? 0, walkthroughId],
    );
  });
  purgeAcknowledgedEvidence(owner.organization_id);
}

export function purgeAcknowledgedEvidence(organizationId: string) {
  const db = getDatabase();
  const rows = db.getAllSync<Removal>(
    `SELECT walkthrough_id, entity_id, kind, relative_path FROM evidence_removals
     WHERE organization_id = ? AND acknowledged = 1 AND relative_path IS NOT NULL`,
    [organizationId],
  );
  for (const row of rows) {
    if (!row.relative_path) continue;
    try {
      deleteCommittedFile(row.relative_path);
      const galleryCopy = `walkthroughs/${row.walkthrough_id}/${row.entity_id}.${row.kind === "video" ? "mp4" : "jpg"}`;
      if (galleryCopy !== row.relative_path) deleteCommittedFile(galleryCopy);
      db.runSync("UPDATE evidence_removals SET relative_path = NULL WHERE walkthrough_id = ? AND entity_id = ?", [
        row.walkthrough_id, row.entity_id,
      ]);
    } catch {
      // Keep the cleanup record so the next reconciliation can retry.
    }
  }
}

export function requestEvidenceRevision(walkthroughId: string) {
  const visit = getWalkthrough(walkthroughId);
  if (!visit?.canEditEstimate || !visit.uploadsMarked) throw new Error("Cannot submit this evidence.");
  getDatabase().runSync("UPDATE walkthroughs SET revision_submit_requested = 1 WHERE id = ?", [walkthroughId]);
}
