import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  findRun: vi.fn(),
  updateRun: vi.fn(),
  updatePendingRun: vi.fn(),
  lockEvidenceRevision: vi.fn(),
  loadSettings: vi.fn(),
  buildEstimateDraft: vi.fn(),
  logPipeline: vi.fn(),
}));

vi.mock("./load-env", () => ({}));
vi.mock("@scopesnap/db", () => ({
  getDb: () => ({
    $transaction: (fn: (tx: object) => unknown) =>
      fn({ aiRun: { update: fake.updateRun } }),
    aiRun: { findFirst: fake.findRun, updateMany: fake.updatePendingRun },
    organizationAiSettings: { findFirst: fake.loadSettings },
  }),
  Prisma: {},
}));
vi.mock("@scopesnap/api", () => ({
  lockEvidenceRevision: fake.lockEvidenceRevision,
  buildEstimateDraft: fake.buildEstimateDraft,
  logPipeline: fake.logPipeline,
}));

import { processScope } from "./process-scope";

describe("scope worker revision fence", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("retires a queued generation superseded by deletion before loading any media or pricing", async () => {
    fake.findRun.mockResolvedValue({
      id: "superseded-run",
      status: "PENDING",
      startStage: "TRANSCRIBE",
      evidenceRevision: 1,
    });
    fake.lockEvidenceRevision.mockResolvedValue({ evidenceRevision: 2 });

    await processScope({
      organizationId: "tenant",
      walkthroughId: "walkthrough",
      generation: 4,
      startStage: "transcribe",
    });

    expect(fake.updatePendingRun).toHaveBeenCalledWith({
      where: { id: "superseded-run", status: "PENDING" },
      data: { status: "FAILED", finishedAt: expect.any(Date) },
    });
    expect(fake.updateRun).not.toHaveBeenCalled();
    expect(fake.loadSettings).not.toHaveBeenCalled();
    expect(fake.buildEstimateDraft).not.toHaveBeenCalled();
  });
});
