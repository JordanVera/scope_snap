import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { getDatabase } from "./database";
import {
  acknowledgeEvidenceRemovals,
  hasPendingEvidenceRemovals,
  queueSubmittedEvidenceRemoval,
  removeDraftEvidence,
  requestEvidenceRevision,
} from "./evidence-removal";
import { deleteCommittedFile } from "./files";
import {
  finishWalkthrough,
  getWalkthrough,
  hasConsent,
  listTimeline,
  recoverInterruptedWalkthroughs,
  applyJobAddress,
  saveSession,
  startQuickWalkthrough,
  startWalkthrough,
  visitUploadsRemaining,
} from "./repository";
import { runSync } from "./sync-engine";

const network = vi.hoisted(() => ({ getNetworkStateAsync: vi.fn() }));
vi.mock("expo-network", () => network);
vi.mock("expo-file-system", () => ({ File: vi.fn(), Paths: {}, UploadType: {} }));
const sqlite = new DatabaseSync(":memory:");
vi.mock("expo-sqlite", () => ({
  openDatabaseSync: () => ({
    execSync: (sql: string) => sqlite.exec(sql),
    runSync: (sql: string, args: SQLInputValue[] = []) => sqlite.prepare(sql).run(...args),
    getFirstSync: (sql: string, args: SQLInputValue[] = []) =>
      (sql.includes("?1") ? sqlite.prepare(sql).get({ "?1": args[0]! }) : sqlite.prepare(sql).get(...args)) ?? null,
    getAllSync: (sql: string, args: SQLInputValue[] = []) =>
      sql.includes("?1") ? sqlite.prepare(sql).all({ "?1": args[0]! }) : sqlite.prepare(sql).all(...args),
    withTransactionSync: (work: () => void) => {
      sqlite.exec("BEGIN");
      try {
        work();
        sqlite.exec("COMMIT");
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  }),
}));
vi.mock("./files", () => ({ captureFile: vi.fn(), deleteCommittedFile: vi.fn() }));
vi.mock("@scopesnap/domain", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@scopesnap/domain")>();
  const { randomUUID } = await import("node:crypto");
  return { ...mod, createId: randomUUID };
});

beforeEach(() => {
  getDatabase();
  vi.clearAllMocks();
  network.getNetworkStateAsync.mockResolvedValue({ isConnected: true, isInternetReachable: true });
  sqlite.exec(`DELETE FROM evidence_removals; DELETE FROM entries; DELETE FROM segments;
    DELETE FROM walkthroughs; DELETE FROM outbox; DELETE FROM project_cache; DELETE FROM consent;`);
  saveSession({ organizationId: "company", clerkOrganizationId: "org", role: "OWNER" });
});
afterAll(() => sqlite.close());

it("stores a capture address on the local job and keeps a later correction", () => {
  const id = startQuickWalkthrough(
    {
      line1: "12 Oak Street",
      city: "Austin",
      region: "TX",
      postalCode: "78701",
    },
    true,
  );
  expect(getWalkthrough(id)?.propertyName).toBe("12 Oak Street, Austin, TX, 78701");
  const projectId = getWalkthrough(id)!.projectId;
  applyJobAddress(
    projectId,
    {
      line1: "44 Pine Street",
      city: "Austin",
      region: "TX",
      postalCode: "78702",
    },
    true,
  );
  expect(getWalkthrough(id)?.propertyName).toBe("44 Pine Street, Austin, TX, 78702");
  const draft = sqlite
    .prepare("SELECT payload FROM outbox WHERE operation_type = 'project.draft'")
    .get() as { payload: string };
  expect(JSON.parse(draft.payload)).toMatchObject({
    line1: "44 Pine Street",
    city: "Austin",
  });
  finishWalkthrough(id);
});

it("opens and resumes the local project draft before consent, and leaves it open after a restart", () => {
  const id = startQuickWalkthrough(null, true);
  expect(hasConsent()).toBe(false);
  expect(startQuickWalkthrough(null, true)).toBe(id);
  expect(recoverInterruptedWalkthroughs()).not.toContain(id);
  expect(getWalkthrough(id)).toMatchObject({ status: "recording", evidenceDraft: true });
  expect(sqlite.prepare("SELECT COUNT(*) AS count FROM project_cache").get()).toMatchObject({ count: 1 });
  finishWalkthrough(id);
  expect(getWalkthrough(id)).toMatchObject({ status: "review", evidenceDraft: false });
  expect(startQuickWalkthrough(null, true)).not.toBe(id);
});

it("starts a separate estimate for a saved project instead of reopening the prior submission", () => {
  const first = startQuickWalkthrough(null, true);
  const projectId = getWalkthrough(first)!.projectId;
  finishWalkthrough(first);
  const next = startWalkthrough(projectId, true);
  expect(next).not.toBe(first);
  expect(startWalkthrough(projectId, true)).toBe(next);
  expect(getWalkthrough(next)).toMatchObject({ projectId, evidenceDraft: true });
});

function photo(walkthroughId: string, status: string) {
  const path = `walkthroughs/${walkthroughId}/captured.jpg`;
  sqlite.prepare(`INSERT INTO entries (id, walkthrough_id, type, relative_path, created_at)
    VALUES ('photo', ?, 'photo', ?, '')`).run(walkthroughId, path);
  sqlite.prepare(`INSERT INTO outbox (id, organization_id, entity_id, operation_type, payload, dependency_ids,
    idempotency_key, created_at, status) VALUES ('op', 'company', 'photo', 'entry.photo', '{}', '[]',
    'entry.photo:photo', '', ?)`).run(status);
  return path;
}

it("removes a never-synced photo and cancels its upload immediately", () => {
  const id = startQuickWalkthrough(null, true);
  const path = photo(id, "local_only");
  removeDraftEvidence(id, [{ id: "photo", kind: "photo" }]);
  expect(listTimeline(id)).toEqual([]);
  expect(sqlite.prepare("SELECT id FROM outbox WHERE id = 'op'").get()).toBeUndefined();
  expect(hasPendingEvidenceRemovals(id)).toBe(false);
  expect(deleteCommittedFile).toHaveBeenCalledWith(path);
});

it("retains attempted and submitted media bytes until the server confirms the deletion", () => {
  const id = startQuickWalkthrough(null, true);
  finishWalkthrough(id);
  sqlite.prepare("UPDATE walkthroughs SET uploads_marked = 1 WHERE id = ?").run(id);
  const path = photo(id, "synchronized");
  queueSubmittedEvidenceRemoval(id, [{ id: "photo", kind: "photo" }]);
  expect(listTimeline(id)).toEqual([]);
  expect(hasPendingEvidenceRemovals(id)).toBe(true);
  expect(deleteCommittedFile).not.toHaveBeenCalled();
  expect(visitUploadsRemaining(id)).toBeGreaterThan(0);
  requestEvidenceRevision(id);
  acknowledgeEvidenceRemovals(id, [{ id: "photo", kind: "photo" }], 1);
  expect(hasPendingEvidenceRemovals(id)).toBe(false);
  expect(getWalkthrough(id)).toMatchObject({ evidenceRevision: 1, revisionSubmitRequested: true });
  expect(deleteCommittedFile).toHaveBeenCalledWith(path);
  acknowledgeEvidenceRemovals(id, [], 0, 0);
  expect(getWalkthrough(id)?.evidenceRevision).toBe(1);
});

it("does not allow a capture-only role to permanently remove submitted evidence", () => {
  const id = startQuickWalkthrough(null, true);
  finishWalkthrough(id);
  photo(id, "synchronized");
  saveSession({ organizationId: "company", clerkOrganizationId: "org", role: "FIELD_TECHNICIAN" });
  expect(() => queueSubmittedEvidenceRemoval(id, [{ id: "photo", kind: "photo" }])).toThrow();
  expect(listTimeline(id)).toHaveLength(1);
  expect(deleteCommittedFile).not.toHaveBeenCalled();
});

function syncClient() {
  const push = vi.fn().mockResolvedValue({});
  const uploadsComplete = vi.fn().mockResolvedValue({});
  const remove = vi.fn().mockResolvedValue({ evidenceRevision: 1 });
  const submit = vi.fn().mockResolvedValue({ state: "queued" });
  const query = vi.fn().mockResolvedValue({ organizationId: "company", role: "OWNER" });
  const client = {
    workspace: { current: { query } },
    sync: { push: { mutate: push } },
    walkthroughs: {
      uploadsComplete: { mutate: uploadsComplete },
      removeEvidence: { mutate: remove },
      submitEvidenceRevision: { mutate: submit },
    },
  } as unknown as Parameters<typeof runSync>[0]["client"];
  return {
    push, uploadsComplete, remove, submit,
    sync: () => runSync({
      client,
      getToken: async () => "test",
      isCurrentCompany: () => true,
      clerkOrganizationId: "org",
      manual: true,
    }),
  };
}

it("does not send an unfinished new project or estimate during foreground sync", async () => {
  const id = startQuickWalkthrough(null, true);
  startWalkthrough(getWalkthrough(id)!.projectId, true);
  photo(id, "local_only");
  const client = syncClient();
  await client.sync();
  expect(client.push).not.toHaveBeenCalled();
  expect(client.uploadsComplete).not.toHaveBeenCalled();
  expect(listTimeline(id)).toHaveLength(1);
});

it("retries removal after reconnect and submits the acknowledged revision exactly once", async () => {
  const id = startQuickWalkthrough(null, true);
  finishWalkthrough(id);
  const other = startQuickWalkthrough(null, true);
  finishWalkthrough(other);
  sqlite.prepare("UPDATE walkthroughs SET uploads_marked = 1 WHERE id = ?").run(id);
  sqlite.exec("UPDATE outbox SET status = 'synchronized'");
  const path = photo(id, "synchronized");
  const items = [{ id: "photo", kind: "photo" as const }];
  queueSubmittedEvidenceRemoval(id, items);
  requestEvidenceRevision(id);
  const client = syncClient();
  network.getNetworkStateAsync.mockResolvedValueOnce({ isConnected: false });
  await client.sync();
  expect(client.remove).not.toHaveBeenCalled();

  client.remove.mockRejectedValueOnce(new Error("Connection interrupted"));
  await client.sync();
  expect(client.submit).not.toHaveBeenCalled();
  expect(client.uploadsComplete).toHaveBeenCalledExactlyOnceWith({ id: other });
  expect(deleteCommittedFile).not.toHaveBeenCalled();
  expect(hasPendingEvidenceRemovals(id)).toBe(true);

  await client.sync();
  expect(client.remove).toHaveBeenLastCalledWith({ walkthroughId: id, items });
  expect(deleteCommittedFile).toHaveBeenCalledWith(path);
  expect(client.submit).toHaveBeenCalledExactlyOnceWith({ walkthroughId: id, expectedRevision: 1 });
  expect(client.push).not.toHaveBeenCalled();
  expect(getWalkthrough(id)).toMatchObject({ evidenceRevision: 1, revisionSubmitRequested: false });
  await client.sync();
  expect(client.remove).toHaveBeenCalledTimes(2);
  expect(client.submit).toHaveBeenCalledTimes(1);
});
