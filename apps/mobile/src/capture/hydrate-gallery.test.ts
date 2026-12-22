import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { hydrateProjectEvidence } from "./hydrate-gallery";
import { getDatabase } from "./database";
import {
  getWalkthrough,
  listTimeline,
  walkthroughForProject,
  walkthroughHasMedia,
} from "./repository";

const sqlite = new DatabaseSync(":memory:");
vi.mock("expo-sqlite", () => ({
  openDatabaseSync: () => ({
    execSync: (sql: string) => sqlite.exec(sql),
    runSync: (sql: string, args: SQLInputValue[] = []) =>
      sqlite.prepare(sql).run(...args),
    getFirstSync: (sql: string, args: SQLInputValue[] = []) => {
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
vi.mock("./files", () => ({
  downloadCaptureFile: async (walkthroughId: string, itemId: string) =>
    `walkthroughs/${walkthroughId}/${itemId}.mp4`,
}));

beforeEach(() => {
  getDatabase();
  sqlite.exec(`
    DELETE FROM entries; DELETE FROM segments; DELETE FROM outbox; DELETE FROM walkthroughs;
    DELETE FROM project_cache; DELETE FROM session_cache;
    INSERT INTO session_cache (id, organization_id, clerk_organization_id, role, updated_at)
      VALUES (1, 'company', 'clerk-org', 'OWNER', '');
    INSERT INTO project_cache (
      project_id, organization_id, name, customer_name, property_name, role, cached_at
    ) VALUES ('project', 'company', 'Evidence test 01', 'Customer', 'Property', 'OWNER', '');
    INSERT INTO walkthroughs (
      id, organization_id, project_id, project_name, customer_name, property_name,
      status, started_at, ended_at
    ) VALUES (
      'empty-local', 'company', 'project', 'Evidence test 01', 'Customer', 'Property',
      'review', '2026-12-21T09:21:00.000Z', '2026-12-21T09:22:00.000Z'
    );
  `);
});
afterAll(() => sqlite.close());

it("copies a server video onto the phone and opens that visit instead of an empty local one", async () => {
  const client = {
    walkthroughs: {
      forProject: {
        query: async () => ({
          storageConfigured: true,
          processingConfigured: false,
          walkthroughs: [
            {
              id: "server-visit",
              status: "review" as const,
              startedAt: "2026-12-21T09:12:00.000Z",
              endedAt: "2026-12-21T09:18:00.000Z",
              interrupted: false,
              uploadsCompletedAt: null,
              items: [
                {
                  id: "server-video",
                  kind: "video" as const,
                  label: "Video",
                  createdAt: "2026-12-21T09:12:00.000Z",
                  detail: "33 seconds",
                  playbackUrl: "https://storage.test/clip.mp4",
                  thumbnailUrl: null,
                  audioUrl: null,
                },
              ],
            },
          ],
        }),
      },
    },
  };

  await expect(hydrateProjectEvidence(client, "project")).resolves.toBe("server-visit");
  expect(walkthroughHasMedia("empty-local")).toBe(false);
  expect(walkthroughHasMedia("server-visit")).toBe(true);
  expect(walkthroughForProject("project")).toBe("server-visit");
  expect(listTimeline("server-visit")).toEqual([
    expect.objectContaining({
      id: "server-video",
      kind: "video",
      relativePath: "walkthroughs/server-visit/server-video.mp4",
      syncStatus: "synchronized",
    }),
  ]);
  expect(getWalkthrough("server-visit")?.uploadsMarked).toBe(false);
});

it("marks uploads complete only when the server recorded uploadsCompletedAt", async () => {
  const client = {
    walkthroughs: {
      forProject: {
        query: async () => ({
          storageConfigured: true,
          processingConfigured: false,
          walkthroughs: [
            {
              id: "server-visit",
              status: "review" as const,
              startedAt: "2026-12-21T09:12:00.000Z",
              endedAt: "2026-12-21T09:18:00.000Z",
              interrupted: false,
              uploadsCompletedAt: "2026-12-21T09:19:00.000Z",
              items: [
                {
                  id: "server-video",
                  kind: "video" as const,
                  label: "Video",
                  createdAt: "2026-12-21T09:12:00.000Z",
                  detail: "33 seconds",
                  playbackUrl: "https://storage.test/clip.mp4",
                  thumbnailUrl: null,
                  audioUrl: null,
                },
              ],
            },
          ],
        }),
      },
    },
  };

  await expect(hydrateProjectEvidence(client, "project")).resolves.toBe("server-visit");
  expect(getWalkthrough("server-visit")?.uploadsMarked).toBe(true);
});
