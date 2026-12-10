import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import { schemaV1, schemaVersion } from "./schema";

let database: SQLiteDatabase | null = null;

export function getDatabase(): SQLiteDatabase {
  if (!database) {
    const opened = openDatabaseSync("capture.db");
    opened.execSync(schemaV1);
    const current = opened.getFirstSync<{ version: number }>(
      "SELECT version FROM schema_meta WHERE id = 1",
    );
    if (!current) {
      opened.runSync("INSERT INTO schema_meta (id, version) VALUES (1, ?)", [schemaVersion]);
    }
    database = opened;
  }
  return database;
}
