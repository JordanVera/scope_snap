import { expect, it } from "vitest";
import { pipelineSteps } from "./pipeline-steps";

it("puts phone uploads ahead of even a completed server run", () => {
  const steps = pipelineSteps({ remaining: 3, phase: "ready_for_review", stages: [] });
  expect(steps[0]).toMatchObject({
    label: "Uploading",
    state: "active",
    detail: expect.stringContaining("3 items"),
  });
  expect(steps.slice(1).every((step) => step.state === "upcoming")).toBe(true);
});

it("shows the first pending stage in pipeline order, not the overall drafting phase", () => {
  const steps = pipelineSteps({
    remaining: 0,
    phase: "drafting_scope",
    stages: [
      { stage: "scope", status: "pending" },
      { stage: "rooms", status: "succeeded" },
      { stage: "observe", status: "pending" },
    ],
  });
  expect(steps.map((step) => step.label)).toEqual([
    "Uploading",
    "Preparing media",
    "Transcribing",
    "Finding rooms",
    "Identifying work",
    "Organizing scope",
    "Preparing questions",
    "Finding gaps",
    "Ready for review",
  ]);
  expect(steps.filter((step) => step.state === "active")).toEqual([
    expect.objectContaining({ label: "Identifying work" }),
  ]);
  expect(steps[3]?.state).toBe("done");
});

it("parks on a human confirmation without spinning", () => {
  const steps = pipelineSteps({ remaining: 0, phase: "awaiting_rooms", stages: [] });
  expect(steps[4]).toMatchObject({ label: "Confirm rooms", state: "waiting" });
  expect(steps.some((step) => step.state === "active")).toBe(false);
});

it("marks the failed step and leaves later stages upcoming", () => {
  const steps = pipelineSteps({
    remaining: 0,
    phase: "failed",
    stages: [{ stage: "clarify", status: "failed" }],
  });
  expect(steps[6]).toMatchObject({ label: "Preparing questions", state: "failed" });
  expect(steps[7]?.state).toBe("upcoming");
});

it("completes the rail when checks succeed", () => {
  const steps = pipelineSteps({
    remaining: 0,
    phase: "ready_for_review",
    stages: [{ stage: "checks", status: "succeeded" }],
  });
  expect(steps.every((step) => step.state === "done")).toBe(true);
});

it("does not show server progress when waiting for sync", () => {
  const steps = pipelineSteps({
    remaining: 1,
    phase: "preparing_media",
    stages: [],
    waitingForSync: true,
  });
  expect(steps[0]?.state).toBe("waiting");
  expect(steps[1]?.state).toBe("upcoming");
});
