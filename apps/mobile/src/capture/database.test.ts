import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { schemaV1, schemaVersion } from "./schema";
import { getDatabase } from "./database";

const sqlite = new DatabaseSync(":memory:");
vi.mock("expo-sqlite", () => ({
  openDatabaseSync: () => ({
    execSync: (sql: string) => sqlite.exec(sql),
    runSync: (sql: string, args: SQLInputValue[] = []) =>
      sqlite.prepare(sql).run(...args),
    getFirstSync: (sql: string, args: SQLInputValue[] = []) =>
      sqlite.prepare(sql).get(...args) ?? null,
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

it("adds uploads_marked when a phone is already marked schema version 3", () => {
  sqlite.exec(schemaV1);
  sqlite.exec("INSERT INTO schema_meta (id, version) VALUES (1, 3)");
  sqlite.exec(`
    ALTER TABLE entries ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE segments ADD COLUMN byte_size INTEGER;
    ALTER TABLE segments ADD COLUMN content_type TEXT;
    ALTER TABLE entries ADD COLUMN byte_size INTEGER;
    ALTER TABLE entries ADD COLUMN content_type TEXT;
    ALTER TABLE outbox ADD COLUMN metadata_ready INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE outbox ADD COLUMN upload_id TEXT;
    ALTER TABLE outbox ADD COLUMN asset_id TEXT;
  `);
  expect(
    sqlite
      .prepare("PRAGMA table_info(walkthroughs)")
      .all()
      .map((row) => (row as { name: string }).name),
  ).not.toContain("uploads_marked");

  getDatabase();

  expect(
    sqlite
      .prepare("PRAGMA table_info(walkthroughs)")
      .all()
      .map((row) => (row as { name: string }).name),
  ).toContain("uploads_marked");
  expect(sqlite.prepare("SELECT version FROM schema_meta WHERE id = 1").get()).toEqual({
    version: schemaVersion,
  });
  expect(sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'evidence_removals'").get())
    .toMatchObject({ name: "evidence_removals" });
  sqlite.close();
});
