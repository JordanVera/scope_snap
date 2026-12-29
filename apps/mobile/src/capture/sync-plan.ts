export const maxSyncAttempts = 8;

const ranks: Record<string, number> = {
  "project.draft": 0,
  "property.address": 0,
  "area.local": 0,
  "walkthrough.start": 1,
  "walkthrough.review": 2,
  "segment.video": 3,
  "segment.voice": 3,
  "entry.note": 4,
  "entry.measurement": 4,
  "entry.room": 4,
  "entry.bookmark": 4,
  "entry.photo": 4,
};

const settled = new Set(["uploaded", "processing", "synchronized"]);

export type SyncCandidate = {
  id: string;
  organizationId: string;
  entityId: string;
  operationType: string;
  dependencyIds: readonly string[];
  segmentId: string | null;
  areaId: string | null;
  status: string;
  createdAt: string;
  metadataReady: boolean;
  attemptCount: number;
  nextAttemptAt: string | null;
};

export function nextAttemptDelayMs(attemptCount: number, random = 0): number {
  const base = 2_000;
  const cap = 15 * 60 * 1000;
  const exponential = Math.min(cap, base * 2 ** Math.max(0, attemptCount - 1));
  const jitter = Math.floor(Math.min(1, Math.max(0, random)) * exponential * 0.2);
  return exponential + jitter;
}

export function outboxBelongsToActiveOrg(rowOrganizationId: string, activeOrganizationId: string | null): boolean {
  return activeOrganizationId !== null && rowOrganizationId === activeOrganizationId;
}

function metadataReadyFor(rows: readonly SyncCandidate[], entityId: string): boolean {
  const related = rows.filter((row) => row.entityId === entityId);
  if (related.length === 0) {
    return true;
  }
  return related.every((row) => row.metadataReady || settled.has(row.status));
}

function earlierOperationReady(rows: readonly SyncCandidate[], row: SyncCandidate): boolean {
  return rows.every((other) => {
    if (other.entityId !== row.entityId || other.id === row.id) {
      return true;
    }
    if (other.createdAt < row.createdAt) {
      return other.metadataReady || other.status === "synchronized";
    }
    return true;
  });
}

export function selectReadyOperations(
  rows: readonly SyncCandidate[],
  activeOrganizationId: string | null,
  nowIso: string,
): SyncCandidate[] {
  const ready = rows.filter((row) => {
    if (!outboxBelongsToActiveOrg(row.organizationId, activeOrganizationId)) {
      return false;
    }
    if (row.status === "synchronized" || row.status === "requires_attention") {
      return false;
    }
    if (row.attemptCount >= maxSyncAttempts && row.status !== "uploaded" && row.status !== "processing") {
      return false;
    }
    if (row.nextAttemptAt && row.nextAttemptAt > nowIso) {
      return false;
    }
    if (!row.dependencyIds.every((dependencyId) => metadataReadyFor(rows, dependencyId))) {
      return false;
    }
    if (row.segmentId && !metadataReadyFor(rows, row.segmentId)) {
      return false;
    }
    if (row.areaId && !metadataReadyFor(rows, row.areaId)) {
      return false;
    }
    return earlierOperationReady(rows, row);
  });

  ready.sort((left, right) => {
    const rank = (ranks[left.operationType] ?? 9) - (ranks[right.operationType] ?? 9);
    if (rank !== 0) {
      return rank;
    }
    return left.createdAt.localeCompare(right.createdAt);
  });
  return ready;
}

export function syncStatusLabel(status: string | null, lastError: string | null): string | null {
  if (!status) {
    return null;
  }
  if (status === "local_only" || status === "pending") {
    return "Waiting to sync";
  }
  if (status === "synchronizing") {
    return "Syncing";
  }
  if (status === "uploaded") {
    return lastError ?? "Uploaded. Media processing is not configured.";
  }
  if (status === "processing") {
    return "Preparing media";
  }
  if (status === "synchronized") {
    return "Synced";
  }
  if (status === "failed" || status === "requires_attention") {
    return lastError ?? "Needs attention";
  }
  return null;
}
