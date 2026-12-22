/** Versioned SQL for the on-device capture database. No ORM. */
export const schemaVersion = 5;

export const schemaV1 = `
CREATE TABLE IF NOT EXISTS schema_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS session_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  organization_id TEXT NOT NULL,
  clerk_organization_id TEXT NOT NULL,
  role TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_cache (
  project_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  property_name TEXT NOT NULL,
  role TEXT NOT NULL,
  cached_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS area_cache (
  area_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_area_id TEXT,
  origin TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS walkthroughs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  project_name TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  property_name TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  left_at TEXT,
  interrupted INTEGER NOT NULL DEFAULT 0,
  active_area_id TEXT,
  active_area_name TEXT
);

CREATE TABLE IF NOT EXISTS segments (
  id TEXT PRIMARY KEY,
  walkthrough_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  duration_ms INTEGER,
  started_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  walkthrough_id TEXT NOT NULL,
  type TEXT NOT NULL,
  segment_id TEXT,
  offset_ms INTEGER,
  area_id TEXT,
  text TEXT,
  measurement TEXT,
  unit TEXT,
  relative_path TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  dependency_ids TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  last_error TEXT,
  next_attempt_at TEXT
);

CREATE TABLE IF NOT EXISTS consent (
  id TEXT PRIMARY KEY,
  accepted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evidence_removals (
  walkthrough_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'video')),
  acknowledged INTEGER NOT NULL DEFAULT 0,
  relative_path TEXT,
  PRIMARY KEY (walkthrough_id, entity_id)
);
`;
