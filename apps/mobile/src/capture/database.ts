import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import { schemaV1, schemaVersion } from "./schema";

let database: SQLiteDatabase | null = null;

function columnNames(db: SQLiteDatabase, table: string): Set<string> {
  const rows = db.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`);
  return new Set(rows.map((row) => row.name));
}

function addColumn(db: SQLiteDatabase, table: string, name: string, definition: string): void {
  if (!columnNames(db, table).has(name)) {
    db.execSync(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}

function migrate(db: SQLiteDatabase): void {
  db.execSync(schemaV1);
  const current = db.getFirstSync<{ version: number }>(
    "SELECT version FROM schema_meta WHERE id = 1",
  );
  if (!current) {
    db.runSync("INSERT INTO schema_meta (id, version) VALUES (1, 1)");
  }
  const version = current?.version ?? 1;
  // Columns stay additive. A phone can already be marked version 3 from an
  // earlier migrate that ran before uploads_marked was added to this list.
  addColumn(db, "entries", "version", "INTEGER NOT NULL DEFAULT 1");
  addColumn(db, "segments", "byte_size", "INTEGER");
  addColumn(db, "segments", "content_type", "TEXT");
  addColumn(db, "entries", "byte_size", "INTEGER");
  addColumn(db, "entries", "content_type", "TEXT");
  addColumn(db, "outbox", "metadata_ready", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "outbox", "upload_id", "TEXT");
  addColumn(db, "outbox", "asset_id", "TEXT");
  addColumn(db, "walkthroughs", "uploads_marked", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "walkthroughs", "evidence_draft", "TEXT");
  addColumn(db, "walkthroughs", "evidence_revision", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "walkthroughs", "processed_evidence_revision", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "walkthroughs", "revision_submit_requested", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "project_cache", "property_id", "TEXT");
  addColumn(db, "project_cache", "address_line1", "TEXT");
  addColumn(db, "project_cache", "address_city", "TEXT");
  addColumn(db, "project_cache", "address_region", "TEXT");
  addColumn(db, "project_cache", "address_postal_code", "TEXT");
  addColumn(db, "project_cache", "latitude", "TEXT");
  addColumn(db, "project_cache", "longitude", "TEXT");
  addColumn(db, "project_cache", "address_locked", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "project_cache", "address_revision", "INTEGER NOT NULL DEFAULT 0");
  if (version < schemaVersion) {
    db.execSync(
      `UPDATE outbox
       SET idempotency_key = operation_type || ':' || entity_id
       WHERE idempotency_key = entity_id`,
    );
    db.execSync(
      "CREATE UNIQUE INDEX IF NOT EXISTS outbox_idempotency_key ON outbox(idempotency_key)",
    );
    db.runSync("UPDATE schema_meta SET version = ? WHERE id = 1", [schemaVersion]);
  }
}

export function getDatabase(): SQLiteDatabase {
  if (!database) {
    const opened = openDatabaseSync("capture.db");
    migrate(opened);
    database = opened;
  }
  return database;
}
