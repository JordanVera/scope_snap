import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { inspectEvidence, pickEvidence, saveLibraryEvidence } from "./library-evidence";
import { listTimeline, visitUploadsRemaining } from "./repository";
import { getDatabase } from "./database";
import { deleteCommittedFile, discardEvidenceCacheCopy } from "./files";

// Run the actual migrations, SQL and transactions, replacing only native APIs.
const sqlite = new DatabaseSync(":memory:");
const picker = vi.hoisted(() => ({
  launchImageLibraryAsync: vi.fn(),
  manipulate: vi.fn(),
  deleteCacheFile: vi.fn(),
}));
vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: picker.launchImageLibraryAsync,
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: "compatible" },
  VideoExportPreset: { HighestQuality: 1 },
}));
vi.mock("expo-image-manipulator", () => ({
  ImageManipulator: { manipulate: picker.manipulate },
  SaveFormat: { JPEG: "jpeg" },
}));
vi.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache/" } },
  File: class {
    size = 1024;
    exists = true;
    constructor(private uri: string) {}
    delete() { picker.deleteCacheFile(this.uri); }
  },
}));
vi.mock("expo-sqlite", () => ({
  openDatabaseSync: () => ({
    execSync: (sql: string) => sqlite.exec(sql),
    runSync: (sql: string, args: SQLInputValue[] = []) =>
      sqlite.prepare(sql).run(...args),
    getFirstSync: (sql: string, args: SQLInputValue[] = []) => {
      // Node treats SQLite's numbered ?1 parameter as named; Expo binds it positionally.
      const statement = sqlite.prepare(sql);
      return (
        (sql.includes("?1")
          ? statement.get({ "?1": args[0]! })
          : statement.get(...args)) ?? null
      );
    },
    getAllSync: (sql: string, args: SQLInputValue[] = []) =>
      sqlite.prepare(sql).all(...args),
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
vi.mock("./files", async (importOriginal) => ({
  ...await importOriginal<typeof import("./files")>(),
  commitCaptureFile: async (id: string, uri: string) =>
    `walkthroughs/${id}/${uri.split("/").pop()}`,
  deleteCommittedFile: vi.fn(),
}));

const photo = {
  type: "image",
  uri: "file:///cache/photo.jpg",
  mimeType: "image/jpeg",
} as const;
const video = {
  type: "video",
  uri: "file:///cache/clip.mp4",
  mimeType: "video/mp4",
  duration: 4123.6,
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  getDatabase();
  sqlite.exec(`
    DROP TRIGGER IF EXISTS fail_outbox;
    DELETE FROM entries; DELETE FROM segments; DELETE FROM outbox; DELETE FROM walkthroughs;
    INSERT INTO walkthroughs (id, organization_id, project_id, project_name, customer_name,
      property_name, status, started_at) VALUES ('visit', 'company', 'project', '', '', '', 'recording', '');
  `);
});
afterAll(() => sqlite.close());

it("commits a mixed selection to one walkthrough with the existing outbox dependencies", async () => {
  for (const asset of [photo, video]) {
    const file = inspectEvidence(asset, 1024);
    if (typeof file === "string") throw new Error(file);
    await saveLibraryEvidence("visit", file);
  }
  expect(
    listTimeline("visit")
      .map((row) => row.relativePath)
      .sort(),
  ).toEqual(["walkthroughs/visit/clip.mp4", "walkthroughs/visit/photo.jpg"]);
  expect(sqlite.prepare("SELECT duration_ms FROM segments").get()?.duration_ms).toBe(
    4124,
  );
  expect(
    sqlite
      .prepare("SELECT operation_type, dependency_ids FROM outbox ORDER BY rowid")
      .all(),
  ).toEqual([
    { operation_type: "entry.photo", dependency_ids: '["visit"]' },
    { operation_type: "segment.video", dependency_ids: '["visit"]' },
  ]);
  expect(visitUploadsRemaining("visit")).toBe(2);
  expect(deleteCommittedFile).not.toHaveBeenCalled();
});

it.each([photo, video])(
  "cleans up only the uncommitted $type copy when enqueue fails",
  async (asset) => {
    const file = inspectEvidence(asset, 1024);
    if (typeof file === "string") throw new Error(file);
    sqlite.exec(
      `CREATE TRIGGER fail_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'full'); END`,
    );
    await expect(saveLibraryEvidence("visit", file)).rejects.toThrow("not saved");
    expect(deleteCommittedFile).toHaveBeenCalledExactlyOnceWith(
      `walkthroughs/visit/${asset.uri.split("/").pop()}`,
    );
    expect(listTimeline("visit")).toEqual([]);
    expect(visitUploadsRemaining("visit")).toBe(0);
  },
);

it("accepts the exact limits but rejects unsupported, empty, oversized or durationless media", () => {
  expect(inspectEvidence(photo, 30 * 1024 ** 2)).toMatchObject({ kind: "photo" });
  expect(inspectEvidence(video, 1024 ** 3)).toMatchObject({ kind: "video" });
  expect(inspectEvidence({ ...photo, mimeType: "image/heic" }, 12)).toContain("heic");
  expect(inspectEvidence({ ...video, mimeType: "video/quicktime" }, 12)).toContain(
    "quicktime",
  );
  expect(inspectEvidence({ ...photo, mimeType: undefined }, 12)).toMatchObject({ kind: "photo" });
  expect(inspectEvidence({ ...video, mimeType: undefined }, 12)).toMatchObject({
    kind: "video",
  });
  expect(inspectEvidence({ ...photo, mimeType: "image/jpg" }, 12)).toMatchObject({
    kind: "photo",
  });
  expect(inspectEvidence(photo, 0)).toContain("empty");
  expect(inspectEvidence(photo, 30 * 1024 ** 2 + 1)).toContain("30 MiB");
  expect(inspectEvidence(video, 1024 ** 3 + 1)).toContain("1 GiB");
  expect(inspectEvidence({ ...video, duration: null }, 12)).toContain("duration");
});

it("normalizes iPhone HEIC and PNG picks and only clears app-owned temporary files", async () => {
  const heic = "file:///cache/ImagePicker/picked.heic";
  const png = "file:///cache/ImagePicker/picked.png";
  const normalized = "file:///cache/ImageManipulator/normalized.jpg";
  picker.launchImageLibraryAsync.mockResolvedValue({
    assets: [
      { ...photo, uri: heic, mimeType: "image/heic" },
      { ...photo, uri: png, mimeType: "image/png" },
      video,
    ],
  });
  const saveAsync = vi.fn().mockResolvedValue({ uri: normalized });
  picker.manipulate.mockReturnValue({ renderAsync: async () => ({ saveAsync }) });
  const result = await pickEvidence({ normalizePhotos: true });

  expect(result.errors).toEqual([]);
  expect(result.files.map(({ kind }) => kind)).toEqual(["photo", "photo", "video"]);
  expect(picker.manipulate.mock.calls).toEqual([[heic], [png]]);
  expect(saveAsync).toHaveBeenCalledWith({ format: "jpeg", compress: 0.9 });
  expect(picker.deleteCacheFile.mock.calls).toEqual([[heic], [png]]);
  discardEvidenceCacheCopy("ph://original");
  discardEvidenceCacheCopy("file:///Photos/original.jpg");
  discardEvidenceCacheCopy(normalized);
  expect(picker.deleteCacheFile.mock.calls).toEqual([[heic], [png], [normalized]]);
});
