import { describe, expect, it } from "vitest";
import {
  maxSyncAttempts,
  nextAttemptDelayMs,
  outboxBelongsToActiveOrg,
  selectReadyOperations,
  type SyncCandidate,
} from "./sync-plan";

function row(overrides: Partial<SyncCandidate> & Pick<SyncCandidate, "id" | "operationType">): SyncCandidate {
  return {
    organizationId: "org-a",
    entityId: overrides.id,
    dependencyIds: [],
    segmentId: null,
    areaId: null,
    status: "pending",
    createdAt: "2026-01-01T00:00:00.000Z",
    metadataReady: false,
    attemptCount: 0,
    nextAttemptAt: null,
    ...overrides,
  };
}

describe("sync planning", () => {
  it("backs off and then stops retrying", () => {
    expect(nextAttemptDelayMs(1, 0)).toBe(2_000);
    expect(nextAttemptDelayMs(2, 0)).toBe(4_000);
    expect(nextAttemptDelayMs(20, 0)).toBe(15 * 60 * 1000);
    expect(nextAttemptDelayMs(2, 1)).toBe(4_000 + 800);
    expect(maxSyncAttempts).toBe(8);
  });

  it("does not retarget another company's queue", () => {
    expect(outboxBelongsToActiveOrg("org-a", "org-b")).toBe(false);
    expect(outboxBelongsToActiveOrg("org-a", null)).toBe(false);
    const ready = selectReadyOperations(
      [row({ id: "walk", operationType: "walkthrough.start", organizationId: "org-a" })],
      "org-b",
      "2026-01-01T00:00:01.000Z",
    );
    expect(ready).toEqual([]);
  });

  it("orders area, walkthrough, segment metadata, then entries", () => {
    const ready = selectReadyOperations(
      [
        row({
          id: "note",
          operationType: "entry.note",
          entityId: "note",
          dependencyIds: ["walk"],
          createdAt: "2026-01-01T00:00:03.000Z",
        }),
        row({
          id: "segment",
          operationType: "segment.video",
          entityId: "segment",
          dependencyIds: ["walk"],
          createdAt: "2026-01-01T00:00:02.000Z",
        }),
        row({
          id: "walk",
          operationType: "walkthrough.start",
          entityId: "walk",
          createdAt: "2026-01-01T00:00:01.000Z",
        }),
        row({
          id: "area",
          operationType: "area.local",
          entityId: "area",
          dependencyIds: ["project-already-on-server"],
          createdAt: "2026-01-01T00:00:04.000Z",
        }),
      ],
      "org-a",
      "2026-01-01T00:00:05.000Z",
    );
    expect(ready.map((item) => item.operationType)).toEqual(["area.local", "walkthrough.start"]);
  });

  it("holds a bookmark until the segment metadata is ready", () => {
    const held = selectReadyOperations(
      [
        row({
          id: "segment",
          operationType: "segment.video",
          entityId: "segment",
          metadataReady: false,
          status: "pending",
        }),
        row({
          id: "mark",
          operationType: "entry.bookmark",
          entityId: "mark",
          segmentId: "segment",
          dependencyIds: ["walk"],
        }),
        row({
          id: "walk",
          operationType: "walkthrough.start",
          entityId: "walk",
          metadataReady: true,
          status: "synchronized",
        }),
      ],
      "org-a",
      "2026-01-01T00:00:05.000Z",
    );
    expect(held.map((item) => item.id)).toEqual(["segment"]);

    const released = selectReadyOperations(
      [
        row({
          id: "segment",
          operationType: "segment.video",
          entityId: "segment",
          metadataReady: true,
          status: "synchronizing",
        }),
        row({
          id: "mark",
          operationType: "entry.bookmark",
          entityId: "mark",
          segmentId: "segment",
          dependencyIds: ["walk"],
        }),
        row({
          id: "walk",
          operationType: "walkthrough.start",
          entityId: "walk",
          metadataReady: true,
          status: "synchronized",
        }),
      ],
      "org-a",
      "2026-01-01T00:00:05.000Z",
    );
    expect(released.map((item) => item.id)).toContain("mark");
  });
});
